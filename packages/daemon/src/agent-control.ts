import { randomUUID } from "node:crypto";
import { MAX_PEER_HOPS, describeGate, isAdminRole, turnHop, type AgentAction, type HandoffInfo, type UserInfo } from "@maalem/protocol";
import type { PullRequestAccess, PullRequestStatus } from "@maalem/ext-api";
import { ActionRefused, actionTarget, capChildMode, blockerCodes, checkClose, checkRemovable, localMergeBlockers, prMergeBlockers, scriptsNamedIn, sessionNodes, spawnedByKey, type SpawnSlots, type WorkFacts } from "./agent-actions.js";
import { can } from "./auth.js";
import type { ChecksPolicy } from "./checks-policy.js";
import type { DeliveryService } from "./delivery.js";
import { deliverOwn, mergeBranch, recorded } from "./delivery-steps.js";
import type { McpTool } from "./mcp.js";
import type { AgentVia, Mount, Session } from "./session.js";
import type { StartRequest } from "./start-sessions.js";
import type { Store } from "./store.js";

/**
 * The tools an agent uses to drive other sessions: start sub-sessions, prompt, stop, close them, deliver their work and merge their
 * pull requests. Who may act on what is `agent-actions.ts`; this gathers the facts, decides whether the agent may act alone (only an
 * unattended session, by a person's grant, and for a merge only when every check says so), runs the step through the same code the
 * pages use, or holds it as an `action` handoff for a person, and audits both (`agent_action`).
 *
 * Merges are where an agent could grade its own work, so they have rules of their own:
 * - a pull request merges alone only when the caller is unattended and `prMergeBlockers` finds nothing: open, at least one check
 *   passed and none pending, failed or skipped, the forge says it can merge and (when it tells) its merge state is `clean`, every
 *   changed file is known and none is CI configuration (`.github/**`, `.gitlab-ci.yml`, `.gitlab/**`, … : the agent could have made
 *   its own CI pass), and the workspace's checks gate is green;
 * - a local merge alone needs the workspace to require its checks, green, and a branch that changes neither CI configuration nor a
 *   file the checks' commands run from (`localMergeBlockers`, `scriptsNamedIn`);
 * - the head a decision was made on is pinned: a held request stores it (and the verdict), the card shows it, and right before the
 *   merge everything is read again: alone, every condition again; approved, the head and the verdict must be what the person saw,
 *   or it fails with "facts changed, ask again". A forge merge is sent with that head (`sha`), and a local merge merges that commit
 *   (`mergeLocal` with `commit`), so a push or commit in between makes it refuse. Nothing is merged while the target session is working.
 */

const MAX_TEXT = 20_000;
const MAX_PENDING = 10;
const MERGE_METHODS = ["merge", "squash", "rebase"] as const;
type MergeMethod = (typeof MERGE_METHODS)[number];

/** What an agent asked, validated: the only thing a held request stores and runs. */
export type ActionArgs =
  | { action: "create"; key: string; prompt: string; repos?: string[]; agent?: string; model?: string; mode?: string; title?: string }
  | { action: "prompt"; target: string; text: string }
  | { action: "stop"; target: string }
  | { action: "close"; target: string; remove: boolean }
  | { action: "deliver"; target: string; mount: string; step: "commit" | "push" | "pr" | "merge"; message?: string; title?: string; body?: string; remote?: string }
  /** `followed`: asked by Maalem itself for the session's own pull request, at this address, once its CI passed (never by a tool call: `parseAction` drops it). */
  | { action: "pr_merge"; target: string; mount: string; method: MergeMethod; followed?: string };

const target = { type: "string", description: "Id of one of your sub-sessions (session_list)" };
const mount = { type: "string", description: "Repository name of that session (session_list shows them)" };
const HELD_NOTE = "Unless your session acts without asking (a mode the human granted), the human approves it first: the answer says which.";

export const AGENT_TOOLS: McpTool[] = [
  {
    name: "session_create",
    description:
      "Start a sub-session in your workspace: another agent, in its own worktree, given a prompt. It works for the same person as you, and you can follow it (session_status), prompt, stop, close and deliver it. " +
      "Use it for work done in parallel, rather than a git worktree or a clone of your own: what you write outside your session's folders is not in the code the human reviews. " +
      `"key" is required: a short name of yours for this creation; calling again with the same key returns the same session instead of a second one. ${HELD_NOTE}`,
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string" },
        prompt: { type: "string", description: "Everything it needs: it has none of your context" },
        repos: { type: "array", items: { type: "string" }, description: "Repository ids (default: every repository of the workspace)" },
        agent: { type: "string" },
        model: { type: "string" },
        mode: { type: "string", description: "Permission mode; never freer than what you run in" },
        title: { type: "string" },
      },
      required: ["key", "prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "session_prompt",
    description: `Send a prompt to one of your sub-sessions (queued if it is working). ${HELD_NOTE}`,
    inputSchema: { type: "object", properties: { id: target, text: { type: "string" } }, required: ["id", "text"], additionalProperties: false },
  },
  {
    name: "session_stop",
    description: `Stop the turn one of your sub-sessions is running. ${HELD_NOTE}`,
    inputSchema: { type: "object", properties: { id: target }, required: ["id"], additionalProperties: false },
  },
  {
    name: "session_close",
    description: `Close one of your sub-sessions. It is archived (its worktree kept); "remove": true deletes it, allowed only when nothing would be lost (no uncommitted change, no unpushed commit) and it started no session. ${HELD_NOTE}`,
    inputSchema: { type: "object", properties: { id: target, remove: { type: "boolean" } }, required: ["id"], additionalProperties: false },
  },
  {
    name: "session_deliver",
    description:
      "Deliver the work of one of your sub-sessions in one repository: commit, push, pr (open a pull request) or merge (into the source repository, without a forge). The workspace's checks apply and are never overridden. " +
      `A local merge goes without the human only when the workspace requires its checks and they are green. ${HELD_NOTE}`,
    inputSchema: {
      type: "object",
      properties: {
        id: target, mount, step: { type: "string", enum: ["commit", "push", "pr", "merge"] },
        message: { type: "string", description: "commit and merge: the commit message" }, title: { type: "string", description: "pr" }, body: { type: "string", description: "pr" },
        remote: { type: "string", description: "push (default origin)" },
      },
      required: ["id", "mount", "step"],
      additionalProperties: false,
    },
  },
  {
    name: "pr_status",
    description: "Read the pull request a session of your workspace opened in one repository: state, checks, whether the forge says it can merge, approvals. Read-only: the human is not asked.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Session id (yours or another of your workspace)" }, mount }, required: ["id", "mount"], additionalProperties: false },
  },
  {
    name: "pr_merge",
    description:
      "Merge the pull request one of your sub-sessions opened. Without the human only when your session acts without asking, every check of the pull request passed (none pending, at least one), the forge says it can merge, " +
      "and the workspace's checks allow it; otherwise the human decides, seeing those facts.",
    inputSchema: { type: "object", properties: { id: target, mount, method: { type: "string", enum: [...MERGE_METHODS] } }, required: ["id", "mount"], additionalProperties: false },
  },
];
export const AGENT_TOOL_NAMES = new Set(AGENT_TOOLS.map((t) => t.name));

export interface AgentControlHost {
  store: Pick<Store, "coordination" | "sessions">;
  session(id: string): Session | undefined;
  sessions(): Session[];
  user(id: string): UserInfo | undefined;
  /** Something about handoffs changed that pages must see. */
  changed(): void;
  budgetBlock(s: Session): string | undefined;
  /** planStart with this request as `me`, then app.startPlanned (no grant: an agent's mode is nobody's). */
  start(req: StartRequest, me: UserInfo, o: { parentId: string; spawnKey: string; promptBy: string; via: AgentVia }): Promise<Session[]>;
  closeSession(s: Session, remove: boolean): Promise<void>;
  /** The commit a local merge of this repository would take, and the files it changes against the source repository's checkout. */
  branchFacts(s: Session, mount: Mount): Promise<{ head: string; files: string[] }>;
  /** The commands of the workspace's checks. */
  checkCommands(workspaceId: string): string[];
  /** By repository: what removing the session would lose (throws when it cannot be read). */
  unsavedWork(s: Session): Promise<WorkFacts[]>;
  delivery: Pick<DeliveryService, "commit" | "push" | "pullRequest" | "merge">;
  checksPolicy: ChecksPolicy;
  slots: SpawnSlots;
  pullRequest(url: string): { extension: string; number: number; access: PullRequestAccess } | undefined;
}

/** What `assess` found: the target, whether the agent may act alone, and the card a person reads when it waits for them. */
interface Assessment {
  target?: Session;
  alone: boolean;
  card: string;
  /** A merge: the head it was assessed on and whether nothing kept it from going alone, kept with a held request. */
  pin?: Pin;
  /** Maalem's own question: what the page needs to say it. */
  asked?: { number: number; why: string[] };
}
/** What a merge decision was made on. */
interface Pin {
  headSha: string;
  green: boolean;
  /** Maalem's own question: what the person was told kept it from going alone. */
  why?: string[];
}
const FACTS_CHANGED = "facts changed since the human was asked (the head or the checks): ask again";
const busy = (t: Session) => t.state === "working" || t.state === "waiting-approval";
const short = (sha: string) => (sha ? line(sha, 41).slice(0, 12) : "unknown");

const str = (args: Record<string, unknown>, k: string, max = MAX_TEXT, optional = false): string | undefined => {
  const v = args[k];
  if (v === undefined && optional) return undefined;
  if (typeof v !== "string" || !v.trim()) throw new ActionRefused(`"${k}" is required (non-empty text)`);
  if (v.length > max) throw new ActionRefused(`"${k}" is too long (max ${max} characters)`);
  return v;
};
const opt = (args: Record<string, unknown>, k: string, max = 200) => str(args, k, max, true);
/** Agent-chosen text in a card the daemon writes: one line, shortened. */
const line = (s: string, max = 120) => {
  const t = s.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The tool call as a request that can be stored, shown and run later (validated again then). */
export function parseAction(tool: string, args: Record<string, unknown>): ActionArgs {
  switch (tool) {
    case "session_create": {
      const repos = args.repos;
      if (repos !== undefined && (!Array.isArray(repos) || repos.length > 20 || repos.some((r) => typeof r !== "string" || !r || r.length > 100))) throw new ActionRefused('"repos" must be a list of repository ids');
      const o = { agent: opt(args, "agent", 100), model: opt(args, "model", 100), mode: opt(args, "mode", 100), title: opt(args, "title", 120) };
      return { action: "create", key: str(args, "key", 100)!.trim(), prompt: str(args, "prompt")!, ...(repos ? { repos: repos as string[] } : {}), ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) };
    }
    case "session_prompt":
      return { action: "prompt", target: str(args, "id", 100)!, text: str(args, "text")! };
    case "session_stop":
      return { action: "stop", target: str(args, "id", 100)! };
    case "session_close":
      return { action: "close", target: str(args, "id", 100)!, remove: args.remove === true };
    case "session_deliver": {
      const step = args.step;
      if (step !== "commit" && step !== "push" && step !== "pr" && step !== "merge") throw new ActionRefused('"step" must be commit, push, pr or merge');
      const o = { message: opt(args, "message", 2000), title: opt(args, "title", 200), body: opt(args, "body", MAX_TEXT), remote: opt(args, "remote", 100) };
      if ((step === "commit" || step === "merge") && !o.message) throw new ActionRefused(`"message" is required to ${step}`);
      if (step === "pr" && !o.title) throw new ActionRefused('"title" is required to open a pull request');
      return { action: "deliver", target: str(args, "id", 100)!, mount: str(args, "mount", 200)!, step, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) };
    }
    case "pr_merge": {
      const method = args.method ?? "merge";
      if (!MERGE_METHODS.includes(method as MergeMethod)) throw new ActionRefused(`"method" must be one of ${MERGE_METHODS.join(", ")}`);
      return { action: "pr_merge", target: str(args, "id", 100)!, mount: str(args, "mount", 200)!, method: method as MergeMethod };
    }
    default:
      throw new ActionRefused(`unknown tool ${tool}`);
  }
}

/** A held request as it was stored, validated again. */
function storedAction(text: string): ActionArgs {
  const stored = JSON.parse(text) as ActionArgs;
  const a = parseAction(toolOf(stored), toolArgs(stored));
  // `hold` only writes what `parseAction` let through, so this mark was put there by the daemon
  return a.action === "pr_merge" && stored.action === "pr_merge" && typeof stored.followed === "string" ? { ...a, followed: stored.followed } : a;
}

/** The pull request a held request is about when Maalem asked by itself: no agent waits for the answer. */
export function followedBy(h: Pick<HandoffInfo, "kind" | "text">): { url: string; headSha: string } | undefined {
  if (h.kind !== "action") return undefined;
  try {
    const { followed, headSha } = JSON.parse(h.text) as { followed?: unknown; headSha?: unknown };
    return typeof followed === "string" ? { url: followed, headSha: String(headSha ?? "") } : undefined;
  } catch {
    return undefined;
  }
}

const ACTION_OF: Record<ActionArgs["action"], AgentAction> = { create: "create", prompt: "prompt", stop: "stop", close: "close", deliver: "deliver", pr_merge: "pr_merge" };

/** A pull request's checks pass only when at least one passed and none is pending, failed or skipped (as `prMergeBlockers` reads them). */
export const checksGreen = (checks: PullRequestStatus["checks"]): boolean => checks.some((c) => c.status === "success") && checks.every((c) => c.status === "success" || c.status === "neutral");

export class AgentControl {
  constructor(private host: AgentControlHost) {}

  /** The person the caller works for: whoever started it, an active account. */
  private owner(caller: Session): UserInfo {
    const u = caller.createdBy ? this.host.user(caller.createdBy) : undefined;
    if (!u || u.revoked) throw new ActionRefused("This session works for nobody who can still act: it cannot drive other sessions.");
    if (!caller.workspaceId) throw new ActionRefused("This session belongs to no workspace: it cannot drive other sessions.");
    return u;
  }

  /** A tool call of `caller`'s agent: read-only answers, or a step run now or held for a person. */
  async call(caller: Session, tool: string, args: Record<string, unknown>): Promise<string> {
    if (tool === "pr_status") return this.prStatus(caller, str(args, "id", 100)!, str(args, "mount", 200)!);
    const a = parseAction(tool, args);
    const owner = this.owner(caller);
    if (a.action === "create") {
      const done = spawnedByKey(caller.events, a.key);
      if (done) return `Already started with this key: session ${done}.`;
      const waiting = this.host.store.coordination.pendingActionByKey(caller.id, a.key);
      if (waiting) return `Already waiting for the human with this key (request ${waiting.id}). Do not ask again; carry on.`;
    }
    const facts = await this.assess(caller, a, owner);
    if (facts.alone) {
      const id = randomUUID().slice(0, 8);
      return this.execute(caller, a, owner, id);
    }
    return this.hold(caller, a, owner, facts);
  }

  /**
   * Everything that refuses the request outright (target, limits, budget, work that would be lost), whether the agent may act alone,
   * and the card a person reads. Run again, as the approver, before an approved request runs.
   */
  private async assess(caller: Session, a: ActionArgs, owner: UserInfo): Promise<Assessment> {
    const unattended = caller.unattended();
    const nodes = sessionNodes(this.host.sessions());
    const who = `"${line(caller.title || caller.id, 60)}" (${caller.id})`;
    if (a.action === "create") {
      const blocked = this.host.budgetBlock(caller);
      if (blocked) throw new ActionRefused(blocked);
      // the limits, as they would apply now (the place is taken for real when it runs)
      const v = this.host.slots.reserve({ caller: caller.id, key: a.key, nodes, events: caller.events, now: Date.now(), logOf: (id) => this.host.session(id)?.events ?? [] });
      if ("slot" in v) v.slot.release();
      const mode = capChildMode(a.mode, unattended ? caller.permissionMode : undefined);
      return { alone: unattended, card: `Session ${who} asks to start a sub-session (agent ${a.agent ?? "default"}, mode ${mode ?? "default"}${a.repos ? `, repositories ${a.repos.join(", ")}` : ""}) with the prompt shown below, for ${owner.name}.` };
    }
    const followed = a.action === "pr_merge" && a.target === caller.id ? a.followed : undefined;
    const t = followed ? caller : this.host.session(actionTarget(caller.id, a.target, nodes).id);
    if (!t) throw new ActionRefused("Unknown session in your workspace.");
    if (t.state === "closed" && a.action !== "close") throw new ActionRefused("That session is closed.");
    const of = `"${line(t.title || t.id, 60)}" (${t.id}, ${t.state})`;
    const mountOf = (name: string) => t.mounts.find((m) => m.name === name) ?? (() => { throw new ActionRefused(`No repository "${line(name, 60)}" in that session: ${t.mounts.map((m) => m.name).join(", ")}`); })();
    switch (a.action) {
      case "prompt": {
        const hop = turnHop(caller.events) + 1;
        const blocked = this.host.budgetBlock(t);
        if (blocked) throw new ActionRefused(blocked);
        return { target: t, alone: unattended && hop <= MAX_PEER_HOPS, card: `Session ${who} asks to send the prompt shown below to ${of}.` };
      }
      case "stop":
        return { target: t, alone: unattended, card: `Session ${who} asks to stop the turn of ${of}.` };
      case "close": {
        if (a.remove) {
          checkRemovable(t.id, nodes);
          checkClose(true, await this.host.unsavedWork(t).catch(() => undefined));
        }
        return { target: t, alone: unattended, card: `Session ${who} asks to ${a.remove ? "delete (nothing would be lost: checked again before it runs)" : "archive"} ${of}.` };
      }
      case "deliver": {
        mountOf(a.mount);
        if (a.step !== "merge") return { target: t, alone: unattended, card: `Session ${who} asks to ${a.step === "pr" ? "open a pull request for" : a.step} the work of ${of} in ${a.mount}.` };
        const f = await this.localMerge(t, mountOf(a.mount));
        const why = f.blockers.length ? `it waits for the human because ${f.blockers.join("; ")}` : "nothing keeps it from going alone";
        return { target: t, alone: unattended && !f.blockers.length, card: `Session ${who} asks to merge the branch of ${of} in ${a.mount} (head ${short(f.head)}) into the source repository: ${why}.`, pin: { headSha: f.head, green: !f.blockers.length } };
      }
      case "pr_merge": {
        const f = await this.prMerge(t, mountOf(a.mount), followed);
        const { status } = f;
        if (status.state !== "open") throw new ActionRefused(`Pull request #${status.number} is ${status.state}.`);
        const facts = [
          `head ${short(status.headSha ?? "")}`,
          `checks: ${status.checks.length ? status.checks.map((c) => `${line(c.name, 40)} ${c.status}`).join(", ") : "none reported"}`,
          `the forge says it ${status.mergeable === true ? "can merge" : status.mergeable === false ? "cannot merge" : "has not decided whether it can merge"}${status.mergeState ? ` (${line(status.mergeState, 20)})` : ""}`,
          `workspace checks: ${!f.gate ? "not required" : f.gate.ok ? "green" : `not green (${describeGate(f.gate)})`}`,
          f.blockers.length ? `it waits for the human because ${f.blockers.join("; ")}` : followed ? "the session asks before it acts" : "nothing keeps it from going alone",
        ];
        return { target: t, alone: unattended && !f.blockers.length, card: `${followed ? `The CI of pull request #${status.number} of ${who} passed. Merge it (${f.forge}, ${a.method})?` : `Session ${who} asks to merge pull request #${status.number} (${f.forge}, ${a.method}) of ${of}:`} ${facts.join("; ")}.`, pin: { headSha: status.headSha ?? "", green: !f.blockers.length }, ...(followed ? { asked: { number: status.number, why: [...(unattended ? [] : ["mode"]), ...blockerCodes(f.blockers)] } } : {}) };
      }
    }
  }

  /**
   * The pull request recorded for this session's repository, and where it stands. It must be that one: the forge's own URL for it is
   * the recorded one and its head is the session's branch (a number alone could name another repository's pull request). `followed`: the
   * address its agent opened, whatever the branch (`prMerge` then keeps it from going alone).
   */
  private async pr(t: Session, m: Mount, followed?: string): Promise<{ forge: string; number: number; access: PullRequestAccess; status: PullRequestStatus }> {
    const url = followed ?? this.host.store.sessions.getDelivery(t.id, m.name).prUrl;
    if (!url) throw new ActionRefused("No pull request is recorded for that repository: open one with session_deliver (step pr).");
    const found = this.host.pullRequest(url);
    if (!found) throw new ActionRefused("No enabled forge extension knows that pull request.");
    const status = await found.access.status(m.repoRoot, found.number).catch((e) => { throw new ActionRefused(`The forge could not be read: ${msg(e)}`); });
    const same = (x: string) => x.trim().replace(/\/+$/, "");
    if (same(status.url) !== same(url) || (!followed && status.head !== m.branch)) throw new ActionRefused(`That is not the pull request of this session: the forge answers for ${line(status.url, 100)} on ${line(status.head, 60)}, not ${line(url, 100)} on ${m.branch}.`);
    return { forge: found.extension, number: found.number, access: found.access, status };
  }

  /** A pull request merge as it stands now: the pull request and why an agent could not merge it alone. */
  private async prMerge(t: Session, m: Mount, followed?: string) {
    const pr = await this.pr(t, m, followed);
    const gate = this.host.checksPolicy.gate(t, m.name);
    const { status } = pr;
    const blockers = prMergeBlockers({ state: status.state, checks: status.checks, mergeable: status.mergeable, mergeState: status.mergeState, files: status.files, filesComplete: status.filesComplete, gateOk: !gate || gate.ok });
    if (!status.headSha) blockers.push("the forge did not give the head commit");
    if (followed) {
      if (status.draft) blockers.push("it is a draft");
      // an agent can print any address: only the session's own branch proves that the work is its own
      if (status.head !== m.branch) blockers.push(`it comes from ${line(status.head, 60)}, not from the session's branch`);
      const left = await this.host.unsavedWork(t).then((all) => all.find((w) => w.mount === m.name), () => undefined);
      if (!left) blockers.push("what the session holds could not be read");
      else if (left.unpushed || left.uncommitted) blockers.push(`the session holds work that is not in it (${left.unpushed} unpushed commit(s), ${left.uncommitted} uncommitted file(s))`);
    }
    return { ...pr, gate, blockers };
  }

  /** A local merge as it stands now: the head it would take and why an agent could not merge it alone. */
  private async localMerge(t: Session, m: Mount): Promise<{ head: string; blockers: string[] }> {
    const facts = await this.host.branchFacts(t, m).catch((e) => { throw new ActionRefused(`The branch could not be read: ${msg(e)}`); });
    const scripts = scriptsNamedIn(t.workspaceId ? this.host.checkCommands(t.workspaceId) : []);
    return { head: facts.head, blockers: localMergeBlockers({ gate: this.host.checksPolicy.gate(t, m.name), files: facts.files, scripts }) };
  }

  private async prStatus(caller: Session, id: string, mountName: string): Promise<string> {
    if (!caller.workspaceId) throw new ActionRefused("This session belongs to no workspace.");
    const t = this.host.session(id);
    if (!t || t.workspaceId !== caller.workspaceId || t.reviewOf) throw new ActionRefused("Unknown session in your workspace. Use the ids session_list returns.");
    const m = t.mounts.find((x) => x.name === mountName);
    if (!m) throw new ActionRefused(`No repository "${line(mountName, 60)}" in that session.`);
    const { forge, status } = await this.pr(t, m);
    const gate = this.host.checksPolicy.gate(t, m.name);
    return [
      `Pull request #${status.number} (${forge}): ${status.state}${status.draft ? ", draft" : ""}, ${line(status.head, 80)} into ${line(status.base, 80)}, ${status.approvals} approval(s).`,
      `Checks: ${status.checks.length ? status.checks.map((c) => `${line(c.name, 60)}: ${c.status}`).join("; ") : "none reported (not green)"}${checksGreen(status.checks) ? " (all passed)" : ""}.`,
      `Mergeable: ${status.mergeable === null ? "not known yet" : status.mergeable ? "yes" : "no"}.`,
      `Workspace checks: ${!gate ? "not required" : gate.ok ? "green" : `not green (${describeGate(gate)})`}.`,
    ].join("\n");
  }

  /** Waits for a person: a pending `action` handoff whose card the daemon wrote, and the request itself as it will run. */
  private hold(caller: Session, a: ActionArgs, owner: UserInfo, facts: Assessment): string {
    if (this.host.store.coordination.pendingHandoffCount(caller.id) >= MAX_PENDING) throw new ActionRefused("Too many requests are already waiting for the human. Wait for a decision before asking more.");
    const id = randomUUID().slice(0, 8);
    const h: HandoffInfo = {
      id, kind: "action", from: caller.id, ...(facts.target ? { to: facts.target.id } : {}), ...(caller.workspaceId ? { workspaceId: caller.workspaceId } : {}), ...(caller.taskId ? { taskId: caller.taskId } : {}),
      text: JSON.stringify(facts.pin ? { ...a, ...facts.pin, ...facts.asked } : a, null, 2), summary: facts.card, status: "pending", createdAt: Date.now(),
    };
    this.host.store.coordination.insertHandoff(h, a.action === "create" ? a.key : undefined);
    caller.note("agent_action", { id, action: ACTION_OF[a.action], ...(facts.target ? { target: facts.target.id } : {}), by: `agent:${caller.id}`, onBehalfOf: owner.id, held: id });
    this.host.changed();
    return `Waiting for the human (request ${id}): ${facts.card} You will be told the result. Do not wait for it; carry on.`;
  }

  /**
   * The CI of the session's pull request passed on `sha`: merged with the owner's rights when the session acts without asking and
   * nothing keeps it from going alone (`prMergeBlockers`, the same as for a sub-session's), else a person is asked. Throws when it could
   * not be decided now.
   */
  async landFollowed(s: Session, o: { url: string; sha: string; dir: string; head: string }): Promise<{ did: "merged" | "asked" | "refused"; message?: string }> {
    const m = s.mounts.find((x) => x.branch === o.head) ?? s.mounts.find((x) => x.repoRoot === o.dir);
    if (!m) throw new ActionRefused("the session works on no such repository");
    const owner = this.owner(s);
    const access = this.host.pullRequest(o.url)?.access;
    const allowed = (await access?.allowedMethods?.(m.repoRoot)) ?? access?.mergeMethods ?? [];
    const a: ActionArgs = { action: "pr_merge", target: s.id, mount: m.name, method: MERGE_METHODS.find((x) => allowed.includes(x)) ?? "merge", followed: o.url };
    const facts = await this.assess(s, a, owner);
    if (facts.pin?.headSha !== o.sha) throw new ActionRefused("its branch moved");
    if (s.busy || s.state === "closed") throw new ActionRefused(`the session is ${s.state}`);
    const same = this.host.store.coordination.pendingHandoffs().some((h) => h.from === s.id && ((f) => f?.url === o.url && f.headSha === o.sha)(followedBy(h)));
    if (same) return { did: "asked" };
    if (!facts.alone) {
      this.hold(s, a, owner, facts);
      return { did: "asked" };
    }
    try {
      return { did: "merged", message: await this.execute(s, a, owner, randomUUID().slice(0, 8), undefined, facts.pin) };
    } catch (e) {
      if (e instanceof ActionRefused) throw e; // something changed right before: looked at again
      return { did: "refused", message: msg(e) };
    }
  }

  /** The question about this pull request no longer stands: it moved to another commit than `sha`, or is no longer open. */
  withdrawFollowed(s: Session, url: string, sha?: string): void {
    const old = this.host.store.coordination.pendingHandoffs().filter((h) => h.from === s.id && ((f) => f?.url === url && f.headSha !== sha)(followedBy(h)));
    for (const h of old) {
      if (!this.host.store.coordination.decideHandoff(h.id, "rejected", undefined, "the pull request moved on")) continue;
      s.note("agent_action", { id: h.id, action: "pr_merge", target: s.id, by: `agent:${s.id}`, onBehalfOf: s.createdBy ?? "", failed: true, withdrawn: true, url, message: "the pull request moved on" });
    }
    if (old.length) this.host.changed();
  }

  /** A person approved a held request: checked again as them, run once, and what came of it recorded. Returns what to tell the agent. */
  async run(h: HandoffInfo, approverId: string): Promise<string> {
    const finish = (outcome: "executed" | "failed", text: string) => {
      this.host.store.coordination.setOutcome(h.id, outcome, text);
      this.host.changed();
      return outcome === "executed" ? `The human approved your request ${h.id}: ${text}` : `The human approved your request ${h.id}, but it could not run: ${text}`;
    };
    const caller = this.host.session(h.from);
    const approver = this.host.user(approverId);
    if (!caller || caller.state === "closed") return finish("failed", "the session that asked is closed");
    if (!approver || approver.revoked) return finish("failed", "unknown approver");
    let a: ActionArgs | undefined;
    try {
      a = storedAction(h.text);
      this.mayApprove(h, approver);
      await this.assess(caller, a, approver);
    } catch (e) {
      // refused before it ran: recorded on the caller too, so the waiting row of its transcript ends
      caller.note("agent_action", { id: h.id, action: a ? ACTION_OF[a.action] : "create", ...(a && "target" in a ? { target: a.target } : {}), ...urlOf(a), by: `agent:${caller.id}`, onBehalfOf: caller.createdBy ?? approver.id, approvedBy: approver.id, failed: true, message: msg(e).slice(0, 300) });
      return finish("failed", msg(e));
    }
    try {
      const stored = JSON.parse(h.text) as Partial<Pin>;
      const why = a.action === "pr_merge" && a.followed ? { why: Array.isArray(stored.why) ? stored.why : [] } : {};
      const pin = isMerge(a) ? { headSha: typeof stored.headSha === "string" ? stored.headSha : "", green: stored.green === true, ...why } : undefined;
      return finish("executed", await this.execute(caller, a, approver, h.id, approver.id, pin));
    } catch (e) {
      return finish("failed", msg(e)); // execute() recorded it
    }
  }

  /** Every pending request of this session is refused: the session that asked is going away. */
  expire(sessionId: string): void {
    const pending = this.host.store.coordination.listHandoffs().filter((h) => h.kind === "action" && h.from === sessionId && h.status === "pending");
    for (const h of pending) this.host.store.coordination.decideHandoff(h.id, "rejected", undefined, "the session that asked was closed");
    if (pending.length) this.host.changed();
  }

  /** Runs the step as `me` (the owner when alone, the approver otherwise) and audits it on the caller, failures included. */
  private async execute(caller: Session, a: ActionArgs, me: UserInfo, id: string, approvedBy?: string, pin?: Pin): Promise<string> {
    const owner = caller.createdBy ?? me.id;
    const audit = (extra: { failed?: boolean; message?: string }) =>
      caller.note("agent_action", { id, action: ACTION_OF[a.action], ...("target" in a ? { target: a.target } : {}), ...urlOf(a), by: `agent:${caller.id}`, onBehalfOf: owner, ...(approvedBy ? { approvedBy } : {}), ...extra });
    try {
      const text = await this.step(caller, a, me, pin);
      audit({ message: text.slice(0, 300) });
      return text;
    } catch (e) {
      audit({ failed: true, message: msg(e).slice(0, 300) });
      throw e;
    }
  }

  /**
   * Right before a merge, the facts read again. Alone (no pin): every condition must still hold. Approved: the head and the verdict
   * must be those the person saw; anything else is a new decision to ask for.
   */
  private recheck(pin: Pin | undefined, now: { head: string; blockers: string[]; /** Every check of the pull request is over, and none failed. */ settled?: boolean }): void {
    if (!pin) {
      if (now.blockers.length) throw new ActionRefused(`It cannot merge without the human now: ${now.blockers.join("; ")}`);
      return;
    }
    if (!pin.headSha || pin.headSha !== now.head || pin.green !== !now.blockers.length) throw new ActionRefused(FACTS_CHANGED);
    // the question said "its CI passed": a yes to it is not a yes to anything that came up since
    if (pin.why && (!now.settled || blockerCodes(now.blockers).some((c) => !pin.why!.includes(c)))) throw new ActionRefused(FACTS_CHANGED);
  }

  /**
   * Who may approve a held request: the person the asking session works for or an admin (the handler checks that), who must also be
   * allowed to do it themselves: a merge is an admin's, the rest needs the right to act on the target session.
   */
  mayApprove(h: HandoffInfo, me: UserInfo): void {
    let a: ActionArgs;
    try {
      a = storedAction(h.text);
    } catch {
      return; // run() fails it with the reason
    }
    if (isMerge(a) && !can.merge(me)) throw new ActionRefused("only an admin can approve a merge");
    if (a.action === "create") return;
    const t = this.host.session(a.target);
    if (t) this.mayActOn(me, t, a);
  }

  /** `me` may do this to `t` themselves: what the pages would let them do. */
  private mayActOn(me: UserInfo, t: Session, a: ActionArgs): void {
    if (isMerge(a)) {
      if (!can.merge(me)) throw new ActionRefused("only an admin can merge");
      return;
    }
    const ok = a.action === "deliver" ? can.deliver(me, t.createdBy) : can.removeSession(me, t.createdBy);
    if (!ok) throw new ActionRefused(`${me.name} may not act on that session: it is someone else's`);
  }

  private async step(caller: Session, a: ActionArgs, me: UserInfo, pin?: Pin): Promise<string> {
    const viaAgent = `agent:${caller.id}`;
    const via: AgentVia = { onBehalfOf: caller.createdBy ?? me.id, hop: turnHop(caller.events) + 1 };
    if (a.action === "create") {
      // the place is taken in this very tick, before anything waits: two calls cannot both pass the last free one
      const v = this.host.slots.reserve({ caller: caller.id, key: a.key, nodes: sessionNodes(this.host.sessions()), events: caller.events, now: Date.now(), logOf: (sid) => this.host.session(sid)?.events ?? [] });
      if ("existing" in v) return `Already started with this key: session ${v.existing}.`;
      try {
        const mode = capChildMode(a.mode, caller.unattended() ? caller.permissionMode : undefined);
        const options = { ...(a.model ? { model: a.model } : {}), ...(mode ? { mode } : {}) };
        const req = { t: "create", workspaceId: caller.workspaceId, prompt: a.prompt, ...(a.repos ? { repoIds: a.repos } : {}), ...(a.agent ? { agent: a.agent } : {}), ...(Object.keys(options).length ? { options } : {}) } as StartRequest;
        // the sub-session works for the person the caller works for, whoever approved it (recorded as approvedBy)
        const owner = this.owner(caller);
        const [child] = await this.host.start(req, owner, { parentId: caller.id, spawnKey: a.key, promptBy: viaAgent, via });
        if (!child) throw new Error("no session was started");
        if (a.title) child.setTitle(line(a.title, 80), "agent");
        caller.note("session_spawned", { id: child.id, key: a.key, by: viaAgent, onBehalfOf: via.onBehalfOf });
        v.slot.done(child.id);
        return `Started session ${child.id}${mode ? ` in mode ${mode}` : ""}. Follow it with session_status.`;
      } catch (e) {
        v.slot.release();
        throw e;
      }
    }
    const t = this.host.session(a.target);
    if (!t) throw new Error("that session is gone");
    this.mayActOn(me, t, a);
    if (isMerge(a) && t.busy) throw new ActionRefused(`${t.id} is working: merge once its turn is over`);
    switch (a.action) {
      case "prompt": {
        const queued = busy(t);
        // waits until the prompt is on its way or queued (not for the turn): a refusal goes through the failed path
        await new Promise<void>((resolve, reject) => void t.submit(a.text, viaAgent, [], via, resolve).then(resolve, reject));
        return queued ? `Queued for ${t.id}: it is working, it gets it next.` : `Sent to ${t.id}.`;
      }
      case "stop":
        await t.cancel();
        return `Stopped the turn of ${t.id}.`;
      case "close":
        if (a.remove) {
          checkRemovable(t.id, sessionNodes(this.host.sessions()));
          checkClose(true, await this.host.unsavedWork(t).catch(() => undefined)); // again, right before: work may have appeared
        }
        await this.host.closeSession(t, a.remove);
        return a.remove ? `Deleted ${t.id}.` : `Archived ${t.id} (its worktree is kept).`;
      case "deliver": {
        const author = { name: me.name, ...(me.email ? { email: me.email } : {}) };
        if (a.step === "commit") {
          let sha = "";
          await deliverOwn({ me, sess: t, action: "commit", mount: a.mount, extra: { message: a.message!.slice(0, 300), viaAgent } }, async () => (sha = await this.host.delivery.commit(t.id, a.mount, a.message!, author)));
          return `Committed ${a.mount} of ${t.id} (${sha.slice(0, 10)}).`;
        }
        if (a.step === "push") {
          await deliverOwn({ me, sess: t, action: "push", mount: a.mount, extra: { ...(a.remote ? { remote: a.remote } : {}), viaAgent } }, (atomic) => this.host.delivery.push(t.id, a.mount, a.remote, atomic));
          return `Pushed ${a.mount} of ${t.id}.`;
        }
        if (a.step === "pr") {
          let url = "";
          // never an override, never out of the task's order
          await deliverOwn({ me, sess: t, action: "pr", mount: a.mount, extra: { title: a.title!.slice(0, 200), viaAgent }, gate: { checks: this.host.checksPolicy } }, async (atomic, verify) => (url = await this.host.delivery.pullRequest(t.id, a.mount, a.title!, a.body ?? "", false, atomic, verify)));
          return `Opened ${url}. Follow its checks with pr_status.`;
        }
        const m = t.mounts.find((x) => x.name === a.mount);
        if (!m) throw new Error("unknown repository");
        const now = await this.localMerge(t, m);
        this.recheck(pin, now);
        // the commit that was checked is what lands: a commit made in between makes the merge refuse
        await mergeBranch({ me, sess: t, mount: a.mount, message: a.message!, checks: this.host.checksPolicy, viaAgent }, (atomic, verify) => this.host.delivery.merge(t.id, a.mount, a.message!, false, author, atomic, verify, now.head));
        return `Merged ${a.mount} of ${t.id} into the source repository.`;
      }
      case "pr_merge": {
        if (!isAdminRole(me.role)) throw new Error("only an admin can merge a pull request");
        const m = t.mounts.find((x) => x.name === a.mount);
        if (!m) throw new Error("unknown repository");
        const f = await this.prMerge(t, m, a.target === caller.id ? a.followed : undefined);
        const { forge, number, access, status } = f;
        if (status.state !== "open") throw new Error(`pull request #${number} is ${status.state}`);
        this.recheck(pin, { head: status.headSha ?? "", blockers: f.blockers, settled: status.checks.every((c) => c.status !== "failure" && c.status !== "pending") });
        // the same gate and audit as the forge panel; no override; pinned to the head that was checked
        this.host.checksPolicy.admitForgeLanding(t, m.name);
        await recorded(t, "merge", m.name, me.id, { forge, message: `#${number} (${a.method})`, viaAgent }, () => access.merge(m.repoRoot, number, a.method, status.headSha || undefined));
        return `Merged pull request #${number}.`;
      }
    }
  }
}

const urlOf = (a: ActionArgs | undefined) => (a?.action === "pr_merge" && a.followed ? { url: a.followed } : {});
const isMerge = (a: ActionArgs) => a.action === "pr_merge" || (a.action === "deliver" && a.step === "merge");

const TOOL_OF: Record<ActionArgs["action"], string> = { create: "session_create", prompt: "session_prompt", stop: "session_stop", close: "session_close", deliver: "session_deliver", pr_merge: "pr_merge" };
/** The stored request as the arguments of the tool call it came from. */
function toolArgs(a: ActionArgs): Record<string, unknown> {
  const { action: _action, ...rest } = a as ActionArgs & Record<string, unknown>;
  if (!("target" in rest)) return rest;
  const { target: id, ...others } = rest as { target: unknown } & Record<string, unknown>;
  return { id, ...others };
}

/** The stored request as the tool call it came from (validated again before it runs). */
function toolOf(a: ActionArgs): string {
  const t = TOOL_OF[a.action];
  if (!t) throw new Error("not a request this daemon knows");
  return t;
}
