import { describeGate, eventAs, unattendedRank, type GateOutcome, type SessionEvent } from "@maalem/protocol";

/**
 * What an agent may do to other sessions through Maalem's tools, as pure rules: which sessions it may act on, how many it may start,
 * and when a session may be removed rather than archived. The tools (coordination.ts) gather the facts and carry out the verdict.
 */

export const AGENT_LIMITS = {
  /** A session a person started is depth 0, its sub-sessions 1, theirs 2: those start none. */
  maxDepth: 2,
  /** Open sub-sessions one session may have. */
  openChildren: 8,
  /** Open sessions agents started in one workspace. */
  openPerWorkspace: 16,
  /** Sessions one agent may start in one turn. */
  perTurn: 4,
  /** Sessions started within an hour in the tree of one session a person started (closed or removed ones count too). */
  perHourPerRoot: 24,
} as const;

export type AgentLimits = { readonly [K in keyof typeof AGENT_LIMITS]: number };

const HOUR = 3_600_000;
const MAX_KEY = 100;

/** The agent may not do what it asked; the message is for the agent (a tool result). */
export class ActionRefused extends Error {}

/** What the rules need to know of a session. */
export interface SessionNode {
  id: string;
  workspaceId?: string | undefined;
  /** The session whose agent started it. */
  parentId?: string | undefined;
  /** Not closed. */
  open: boolean;
  createdAt: number;
}
export type Nodes = ReadonlyMap<string, SessionNode>;

/** The daemon's sessions as the rules see them. */
export function sessionNodes(list: Iterable<{ id: string; workspaceId?: string | undefined; parentId?: string | undefined; state: string; createdAt: number }>): Map<string, SessionNode> {
  return new Map([...list].map((s) => [s.id, { id: s.id, workspaceId: s.workspaceId, parentId: s.parentId, open: s.state !== "closed", createdAt: s.createdAt }]));
}

/** The sessions above this one, its parent first. Stops at a session that is gone, and never loops on bad data. */
export function ancestors(id: string, nodes: Nodes): string[] {
  const up: string[] = [];
  const seen = new Set([id]);
  for (let p = nodes.get(id)?.parentId; p && !seen.has(p); p = nodes.get(p)?.parentId) {
    up.push(p);
    seen.add(p);
    if (!nodes.has(p)) break;
  }
  return up;
}
export const depthOf = (id: string, nodes: Nodes): number => ancestors(id, nodes).length;
/** The session a person started at the top of this one's tree (itself when a person started it). */
export const rootOf = (id: string, nodes: Nodes): string => ancestors(id, nodes).at(-1) ?? id;
export const isDescendant = (id: string, of: string, nodes: Nodes): boolean => ancestors(id, nodes).includes(of);

/**
 * The session an agent may act on: one of its own workspace that it started, directly or through its sub-sessions. Never itself, never
 * its parent, never a session a person started.
 */
export function actionTarget(callerId: string, targetId: string, nodes: Nodes): SessionNode {
  const caller = nodes.get(callerId);
  if (!caller?.workspaceId) throw new ActionRefused("This session belongs to no workspace: it cannot act on other sessions.");
  const target = nodes.get(targetId);
  if (!target || target.workspaceId !== caller.workspaceId) throw new ActionRefused("Unknown session in your workspace. Use the ids session_list returns.");
  if (target.id === caller.id) throw new ActionRefused("A session cannot act on itself through these tools.");
  if (!isDescendant(target.id, caller.id, nodes)) throw new ActionRefused("You can only act on the sessions you started (your sub-sessions and theirs).");
  return target;
}

/** The session this caller already started with this key, from its own log (a retried creation gets it back instead of a second one). */
export function spawnedByKey(events: readonly SessionEvent[], key: string): string | undefined {
  for (const e of events) {
    const s = eventAs(e, "session_spawned");
    if (s && s.data.key === key && typeof s.data.id === "string") return s.data.id;
  }
  return undefined;
}

/** How many sessions the caller started in its current turn (since its last prompt). */
export function spawnedThisTurn(events: readonly SessionEvent[]): number {
  let n = 0;
  for (let i = events.length - 1; i >= 0 && events[i]!.kind !== "user_prompt"; i--) if (events[i]!.kind === "session_spawned") n++;
  return n;
}

export interface CreateRequest {
  caller: string;
  /** The caller's idempotency key for this creation. */
  key: string;
  nodes: Nodes;
  /** The caller's log: its earlier creations by key, and those of this turn. */
  events: readonly SessionEvent[];
  now: number;
  /** The log of a session of the tree: its `session_spawned` entries count for the hourly limit, also for children since removed. */
  logOf?(id: string): readonly SessionEvent[];
  /** How many sessions at once (a race): agents start one. */
  racers?: number;
}

/** A place held for a session being started: `done` once it exists and the caller's log names it (`session_spawned`), `release` if it could not be started. */
export interface Slot {
  done(id: string): void;
  release(): void;
}

interface Held {
  caller: string;
  key: string;
  workspace: string;
  root: string;
}

/**
 * The places of the sessions agents are starting. `reserve` checks the limits and holds a place in the same synchronous step, so two
 * calls that both wait on a slow start cannot both pass the last free place. The hourly limit counts the rows of the tree, the
 * `session_spawned` entries of their logs (`logOf`: they outlive a restart and a removed child) and the starts this book saw (`done`).
 */
export class SpawnSlots {
  private held = new Set<Held>();
  /** By root: id → when it was started, for the hourly limit. */
  private started = new Map<string, Map<string, number>>();

  constructor(private limits: AgentLimits = AGENT_LIMITS) {}

  /** `existing`: the caller already started a session with this key. Throws `ActionRefused` when a limit is reached. */
  reserve(r: CreateRequest): { existing: string } | { slot: Slot } {
    const key = r.key.trim();
    if (!key || key.length > MAX_KEY) throw new ActionRefused(`"key" is required: a short text of yours (at most ${MAX_KEY} characters) that names this creation, so a retry does not start a second session`);
    if ((r.racers ?? 1) > 1) throw new ActionRefused("An agent cannot start a race: start one session at a time.");
    const caller = r.nodes.get(r.caller);
    if (!caller?.open) throw new ActionRefused("unknown session");
    if (!caller.workspaceId) throw new ActionRefused("This session belongs to no workspace: it cannot start sessions.");
    const existing = spawnedByKey(r.events, key);
    if (existing) return { existing };
    const held = [...this.held];
    if (held.some((h) => h.caller === r.caller && h.key === key)) throw new ActionRefused("A session with this key is already being started: wait for that answer.");
    const L = this.limits;
    if (depthOf(r.caller, r.nodes) + 1 > L.maxDepth) throw new ActionRefused(`Sub-sessions cannot be nested deeper than ${L.maxDepth} levels: do this work yourself, or ask the session above you.`);
    const nodes = [...r.nodes.values()];
    const children = nodes.filter((n) => n.open && n.parentId === r.caller).length + held.filter((h) => h.caller === r.caller).length;
    if (children >= L.openChildren) throw new ActionRefused(`You already have ${L.openChildren} open sub-sessions: archive the finished ones first.`);
    const workspace = caller.workspaceId;
    const inWorkspace = nodes.filter((n) => n.open && n.parentId && n.workspaceId === workspace).length + held.filter((h) => h.workspace === workspace).length;
    if (inWorkspace >= L.openPerWorkspace) throw new ActionRefused(`This workspace already has ${L.openPerWorkspace} open sessions started by agents: archive some first.`);
    if (spawnedThisTurn(r.events) + held.filter((h) => h.caller === r.caller).length >= L.perTurn) throw new ActionRefused(`You already started ${L.perTurn} sessions in this turn: wait for them, or finish the turn.`);
    const root = rootOf(r.caller, r.nodes);
    const since = r.now - HOUR;
    const tree = nodes.filter((n) => rootOf(n.id, r.nodes) === root);
    const recent = new Set(tree.filter((n) => n.parentId && n.createdAt > since).map((n) => n.id));
    // what the sessions of the tree say they started (a removed child is gone from the rows, not from its parent's log)
    for (const n of tree) for (const e of r.logOf?.(n.id) ?? []) {
      const sp = e.ts > since ? eventAs(e, "session_spawned") : undefined;
      if (sp && typeof sp.data.id === "string") recent.add(sp.data.id);
    }
    for (const [id, at] of this.started.get(root) ?? []) if (at > since) recent.add(id);
    if (recent.size + held.filter((h) => h.root === root).length >= L.perHourPerRoot) throw new ActionRefused(`${L.perHourPerRoot} sessions were already started from this tree in the last hour: wait, or ask the human.`);
    const h: Held = { caller: r.caller, key, workspace, root };
    this.held.add(h);
    return {
      slot: {
        done: (id) => {
          if (!this.held.delete(h)) return;
          const at = this.started.get(root) ?? new Map<string, number>();
          for (const [x, t] of at) if (t <= since) at.delete(x);
          at.set(id, r.now);
          this.started.set(root, at);
        },
        release: () => void this.held.delete(h),
      },
    };
  }
}

/**
 * The mode a sub-session may start in: a mode that asks, as requested; one that does not, at most what its parent runs unattended now
 * (`parentUnattended`: the parent's mode when `Session.unattended()`, else undefined), lowered to that level, or to the default mode
 * (undefined) when the parent itself asks.
 */
export function capChildMode(requested: string | undefined, parentUnattended: string | undefined): string | undefined {
  const want = unattendedRank(requested);
  if (want === 0) return requested;
  const cap = unattendedRank(parentUnattended);
  if (cap === 0) return undefined;
  return want <= cap ? requested : parentUnattended;
}

/**
 * A session that started others is never removed, by a person or an agent, while one of them remains (open or archived): the rows are
 * what the depth and hourly limits read, and a missing middle row would let a grandchild count as a child. Archiving stays possible.
 */
export function checkRemovable(id: string, nodes: Nodes): void {
  const kids = [...nodes.values()].filter((n) => n.parentId === id).length;
  if (kids) throw new ActionRefused(`This session started ${kids} sub-session(s) that still exist: remove them first, or archive it instead.`);
}

/** What a session's worktree holds that removing it would lose. */
export interface WorkFacts {
  mount: string;
  /** Commits of its branch that no remote has. */
  unpushed: number;
  /** Files changed or added and not committed. */
  uncommitted: number;
}

/**
 * Archiving (closing, the worktree kept) is always allowed on a session the agent may act on. Removing it (worktree and branch gone)
 * only when nothing would be lost: no unpushed commit, no uncommitted change, in every repository. Facts that could not be read
 * (`undefined`) refuse the removal.
 */
export function checkClose(remove: boolean, work: readonly WorkFacts[] | undefined): void {
  if (!remove) return;
  if (!work) throw new ActionRefused("What this session holds could not be read: archive it instead (remove: false).");
  const at = work.filter((w) => w.unpushed > 0 || w.uncommitted > 0);
  if (at.length) {
    const said = at.map((w) => `${w.mount}: ${[w.unpushed ? `${w.unpushed} unpushed commit(s)` : "", w.uncommitted ? `${w.uncommitted} uncommitted file(s)` : ""].filter(Boolean).join(", ")}`);
    throw new ActionRefused(`Removing it would lose work (${said.join("; ")}): archive it instead (remove: false).`);
  }
}

/**
 * Where forges keep CI configuration. A branch that changes any of it can make its own checks pass, so its merge never goes without a
 * person (`.github/` as a whole: workflows, actions, CODEOWNERS and branch rules files all live there).
 */
const CI_CONFIG: RegExp[] = [
  /^\.github\//, /^\.gitlab-ci\.ya?ml$/, /^\.gitlab\//, /^\.circleci\//, /^\.buildkite\//, /^\.drone\.ya?ml$/, /^\.woodpecker(\/|\.ya?ml$)/,
  /^\.travis\.ya?ml$/, /^Jenkinsfile$/, /^azure-pipelines\.ya?ml$/, /^bitbucket-pipelines\.ya?ml$/, /^\.forgejo\//, /^\.gitea\//,
];
export const ciConfigFiles = (paths: readonly string[]): string[] => paths.filter((p) => CI_CONFIG.some((re) => re.test(p)));

/**
 * The files of the repository a workspace check's command runs from, as far as the command names them: relative paths and scripts it
 * calls, `package.json` for a package manager, `Makefile` / `justfile` for make / just. A best effort: a command that runs a file it does
 * not name is not seen, which is why the local merge also needs the checks themselves green.
 */
export function scriptsNamedIn(commands: readonly string[]): string[] {
  const out = new Set<string>();
  for (const cmd of commands) {
    for (const raw of cmd.split(/[\s;&|()<>]+/)) {
      const tok = raw.replace(/^['"]|['"]$/g, "");
      if (!tok || tok.startsWith("-") || tok.includes("://") || tok.startsWith("/") || tok.includes("..")) continue;
      if (["npm", "npx", "yarn", "pnpm", "bun", "bunx"].includes(tok)) out.add("package.json");
      else if (tok === "make") out.add("Makefile");
      else if (tok === "just") out.add("justfile");
      else if (tok.includes("/") || /\.(sh|bash|js|mjs|cjs|ts|py|rb|pl)$/.test(tok)) out.add(tok.replace(/^\.\//, ""));
    }
  }
  return [...out];
}

/** What a pull request merge decision reads. `gateOk`: the workspace's checks gate lets it through. */
export interface PrMergeFacts {
  state: string;
  checks: readonly { name: string; status: string }[];
  mergeable: boolean | null;
  /** The forge's verdict when it gives one (`clean` = every rule of the target branch met). */
  mergeState?: string | undefined;
  files: readonly string[];
  filesComplete: boolean;
  gateOk: boolean;
}

/**
 * Why an agent may not merge this pull request without a person (empty: it may, if its session is unattended). It must be open; at least
 * one check passed and none is pending, failed or skipped (an empty list is not green, a skipped check did not run); the forge says it can
 * merge and, when it tells, that the branch's rules are met (`clean`); every changed file is known and none is CI configuration (the
 * agent could have made its own CI pass); and the workspace's checks gate is green.
 */
export function prMergeBlockers(f: PrMergeFacts): string[] {
  const out: string[] = [];
  if (f.state !== "open") out.push(`the pull request is ${f.state}`);
  if (!f.checks.some((c) => c.status === "success")) out.push("no check passed");
  const bad = f.checks.filter((c) => c.status !== "success" && c.status !== "neutral");
  if (bad.length) out.push(`checks not passed: ${bad.map((c) => `${c.name} ${c.status}`).join(", ")}`);
  if (f.mergeable !== true) out.push(`the forge ${f.mergeable === false ? "says it cannot merge" : "has not said it can merge"}`);
  if (f.mergeState !== undefined && f.mergeState !== "clean") out.push(`the forge's merge state is ${f.mergeState}, not clean`);
  if (!f.filesComplete) out.push("not all its files are known");
  const ci = ciConfigFiles(f.files);
  if (ci.length) out.push(`it changes CI configuration (${ci.slice(0, 5).join(", ")})`);
  if (!f.gateOk) out.push("the workspace's checks are not green");
  return out;
}

/** Each blocker of a pull request as a stable word, for the page to say in the person's language. */
const BLOCKER_CODES: [string, RegExp][] = [
  ["ciConfig", /^it changes CI/], ["checks", /^(no check passed|checks not passed)/], ["forge", /^the forge/], ["files", /^not all its files/],
  ["workspaceChecks", /^the workspace's checks/], ["branch", /^it comes from/], ["unsaved", /^(the session holds|what the session holds)/], ["draft", /^it is a draft/],
];
export const blockerCodes = (blockers: readonly string[]): string[] => [...new Set(blockers.flatMap((b) => BLOCKER_CODES.find(([, re]) => re.test(b))?.[0] ?? []))];

/**
 * Why an agent may not merge a branch into the source repository without a person (empty: it may, if unattended). The workspace must
 * require its checks and they must be green, and the branch must change neither CI configuration nor a file the checks run from.
 */
export function localMergeBlockers(f: { gate: GateOutcome | undefined; files: readonly string[]; scripts: readonly string[] }): string[] {
  const out: string[] = [];
  if (!f.gate) out.push("the workspace does not require its checks");
  else if (!f.gate.ok) out.push(`the workspace's checks are not green (${describeGate(f.gate)})`);
  const ci = ciConfigFiles(f.files);
  if (ci.length) out.push(`it changes CI configuration (${ci.slice(0, 5).join(", ")})`);
  const scripts = f.files.filter((p) => f.scripts.includes(p));
  if (scripts.length) out.push(`it changes what the checks run (${scripts.slice(0, 5).join(", ")})`);
  return out;
}
