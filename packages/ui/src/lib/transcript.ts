import { i18n, formatTag, t } from "@/i18n";
import { readCarried, type Carried } from "@/lib/carried";
import { describeRule } from "@/lib/protocolText";
import { compactionOf, endsTurn, toolMetaOf, type AgentAction, type AttachmentRef, type OutsideWork, type PermissionEventData, type PermissionOption, type SessionEvent, type TurnPart } from "@maalem/protocol";

export type TranscriptItem =
  /** `carried`: no person wrote this prompt, it brought these messages of other sessions or notices of Maalem; drawn apart, never as the person's bubble. */
  | { kind: "user"; key: string; text: string; by?: string; carried?: Carried[]; /** What was sent with it, named only (`PromptAttachments` fetches the bytes). */ attachments?: AttachmentRef[] }
  /** A message this session sent to another (`held`: it waits for a person). `title` is empty when the log does not say it. */
  | { kind: "message"; key: string; id: string; title: string; session: string; held?: boolean }
  /**
   * What an agent did to another session through Maalem's tools (`agent_action`, `session_spawned`), or, on a sub-session, who started
   * it (`spawned`). `session`: the other session; `role`: waiting for a person, done, failed, a sub-session started, started by.
   */
  | { kind: "agentAction"; key: string; role: "held" | "done" | "failed" | "refused" | "withdrawn" | "spawned" | "spawnedBy"; id?: string; action?: AgentAction; session?: string; approvedBy?: string; onBehalfOf?: string; message?: string }
  | { kind: "agent"; key: string; text: string; /** when the last chunk of this answer arrived */ ts: number }
  | { kind: "thought"; key: string; text: string }
  | {
      kind: "tool";
      key: string;
      title: string;
      toolKind: string;
      status: string;
      /** Agent-side tool name (Bash, Read, Edit…), when the adapter says it. */
      name?: string;
      input?: Record<string, unknown>;
      /** Text the tool returned (code fences stripped). */
      output?: string;
      /** How many images its result carries (their data is asked for when shown). */
      images?: number;
      /** File edits the tool proposes or made. */
      diffs: { path: string; oldText: string; newText: string }[];
      path?: string;
      /** The tool call id the agent knows it by. */
      id?: string;
      /** What a subagent did, when this call started one. */
      children: ToolItem[];
      startedAt: number;
      endedAt?: number;
    }
  | {
      kind: "permission";
      key: string;
      id: string;
      title: string;
      rawInput?: unknown;
      toolKind?: string;
      diffs: { path: string; oldText: string; newText: string }[];
      options: PermissionOption[];
      resolved: boolean;
      chosen?: string | null;
      reason?: string;
    }
  | { kind: "plan"; key: string; entries: { content: string; status: string }[] }
  /** The files a turn changed, or what changed outside one (`outside`); `seq` is the log entry's, to ask for its diff; `ts` is when the picture was taken. */
  | { kind: "changes"; key: string; seq: number; ts: number; parts: TurnPart[]; outside: boolean }
  | { kind: "note"; key: string; text: string; tone?: "error" | "warn"; /** a button the reader can press on this note */ action?: "continue" | "login"; /** the logins the agent offers (action "login") */ logins?: { id: string; name: string }[]; /** where a login stands (the notes `auth_login` writes) */ login?: "started" | "output" | "done" | "failed" }
  /** The agent summed up the conversation to make room in its context (`before`, `after`: tokens): it remembers less, the log keeps everything. */
  | { kind: "compaction"; key: string; id: string; state: "running" | "done" | "failed"; before?: number; after?: number }
  /** Actions of the older conversation whose detail this page has not asked for yet (`whole`). */
  | { kind: "skipped"; key: string; count: number }
  /** Something the agent runtime says about itself (not the model): shown small and dismissible. */
  | { kind: "notice"; key: string; title: string; url?: string };

/** The attachments a stored prompt names, read defensively (older logs have none, a hand-edited one may be anything). */
export function attachmentsOf(v: unknown): AttachmentRef[] {
  if (!Array.isArray(v)) return [];
  return v.filter((a): a is AttachmentRef => !!a && typeof a === "object" && typeof a.id === "string" && typeof a.name === "string" && typeof a.mime === "string" && typeof a.kind === "string");
}

interface ToolContent {
  type?: string;
  path?: string;
  oldText?: string | null;
  newText?: string;
  content?: { text?: string };
}

interface Update {
  sessionUpdate?: string;
  messageId?: string;
  /** A text chunk for messages, a list of blocks for tool calls. */
  content?: { text?: string } | ToolContent[];
  toolCallId?: string;
  title?: string;
  kind?: string;
  status?: string;
  entries?: { content: string; status: string }[];
  name?: string;
  rawInput?: unknown;
  rawOutput?: unknown;
  locations?: { path?: string }[];
  toolName?: string;
  parentToolCallId?: string | null;
  /** Legacy: events stored before the neutral fields above (`toolMetaOf` reads both). */
  _meta?: unknown;
}

/** A turn cut short by a daemon stop is not a failure of the agent: say what happened and offer to go on. */
export function interruptedNote(key: string, reason: string): Extract<TranscriptItem, { kind: "note" }> {
  if (/^daemon (restarted|shutdown)/.test(reason)) {
    return { kind: "note", key, text: t("transcriptLib.interrupted"), tone: "warn", action: "continue" };
  }
  return { kind: "note", key, text: t("transcriptLib.interruptedWith", { reason }), tone: "error" };
}

export type ToolItem = Extract<TranscriptItem, { kind: "tool" }>;

const unfence = (t: string) => t.replace(/^```[^\n]*\n/, "").replace(/\n?```\s*$/, "");

/** Merge what a tool_call / tool_call_update carries into the tool row (later updates win). */
function mergeTool(t: ToolItem, u: Update): void {
  if (u.title) t.title = u.title;
  if (u.status) t.status = u.status;
  if (u.kind) t.toolKind = u.kind;
  const name = u.name ?? toolMetaOf(u).name;
  if (name) t.name = name;
  if (u.rawInput && typeof u.rawInput === "object" && Object.keys(u.rawInput).length) t.input = u.rawInput as Record<string, unknown>;
  if (u.locations?.[0]?.path) t.path = u.locations[0].path;
  const images = Array.isArray(u.content) ? u.content.filter((c) => (c.content as { type?: string } | undefined)?.type === "image").length : 0;
  if (images) t.images = images;
  for (const c of Array.isArray(u.content) ? u.content : []) {
    if (c.type === "diff" && c.path) {
      const d = { path: c.path, oldText: c.oldText ?? "", newText: c.newText ?? "" };
      const i = t.diffs.findIndex((x) => x.path === d.path);
      if (i >= 0) t.diffs[i] = d;
      else t.diffs.push(d);
    } else if (c.content?.text) {
      t.output = unfence(c.content.text);
    }
  }
}

/** Fold the append-only event log into what a human wants to read. */
const pasts = new WeakMap<object, { lang: string; items: TranscriptItem[] }>();
/**
 * `foreign`: a conversation kept by an agent outside Maalem, where nothing says who typed a prompt: every one stays the person's.
 * `whole`: the seq from which the log has everything; before it, what the agent did is only counted.
 */
export function buildTranscript(events: SessionEvent[], { foreign = false, whole = 0 }: { foreign?: boolean; whole?: number } = {}): TranscriptItem[] {
  const out: TranscriptItem[] = [];
  const tools = new Map<string, Extract<TranscriptItem, { kind: "tool" }>>();
  const perms = new Map<string, Extract<TranscriptItem, { kind: "permission" }>>();
  const compactions = new Map<string, Extract<TranscriptItem, { kind: "compaction" }>>();
  type Streaming = Extract<TranscriptItem, { kind: "agent" | "thought" }>;
  let streaming = null as Streaming | null; // cast: keeps TS from narrowing this to `null`
  /** The message `streaming` is made of: two that follow each other are two answers. */
  let streamingId: string | undefined;
  /** Where each request that waited for a person is in `out`: its outcome replaces that row. */
  const heldAt = new Map<string, number>();
  /** Each message received, to name it and quote it on the prompt that carried it. */
  const received = new Map<string, { title: string; text: string }>();
  /** The person's last message that came through the agent, to add its other blocks to it. */
  let relayed: { item: Extract<TranscriptItem, { kind: "user" }>; id?: string; seq: number } | undefined;

  /** What each restart of the agent writes again ("resumed", "Remote Control connected"): with nothing in between, once is enough. */
  const restarts = new Map<TranscriptItem, "resumed" | "remote">();
  const restart = (what: "resumed" | "remote", item: TranscriptItem) => {
    for (let i = out.length - 1; i >= 0 && restarts.has(out[i]!); i--) if (restarts.get(out[i]!) === what) out.splice(i, 1);
    restarts.set(item, what);
    out.push(item);
  };

  /** A turn cut short says nothing more of the compaction it was at. */
  const settle = () => { for (const c of compactions.values()) if (c.state === "running") c.state = "failed"; };

  for (const ev of events) {
    const key = String(ev.seq);
    if (endsTurn(ev) || ev.kind === "interrupted" || ev.kind === "agent_exit") settle();
    const d = ev.data as Record<string, unknown>;
    switch (ev.kind) {
      case "user_prompt": {
        streaming = null;
        const attachments = attachmentsOf(d.attachments);
        const origin = d.origin as { kind?: string; messages?: unknown } | undefined;
        const text = String(d.text ?? "");
        const by = typeof d.by === "string" && d.by ? d.by : undefined;
        const named = !by && origin?.kind === "peer" && Array.isArray(origin.messages) ? origin.messages.filter((m): m is { id: string; from?: string } => typeof (m as { id?: unknown } | null)?.id === "string") : [];
        // the text itself is only read when the log says that no person sent it (a person's prompt always has its author)
        const written = by || foreign ? undefined : readCarried(text);
        const carried: Carried[] | undefined = by?.startsWith("agent:")
          ? [{ kind: "message", title: "", session: by.slice(6), text }]
          : named.length
            ? named.map((m, i) => {
                const own = written?.length === named.length ? written[i] : undefined;
                return { kind: "message", id: m.id, session: String(m.from ?? ""), title: received.get(m.id)?.title || (own?.kind === "message" ? own.title : ""), text: received.get(m.id)?.text || own?.text || (named.length === 1 ? text : "") };
              })
            : written;
        // "session resumed" just before says the same thing
        if (carried?.some((c) => c.kind === "notice" && c.about === "restarted")) for (let i = out.length - 1; i >= 0 && restarts.has(out[i]!); i--) if (restarts.get(out[i]!) === "resumed") out.splice(i, 1);
        // with nothing recognised (an unknown form, a message not named), the prompt stays a bubble: its text is all there is
        out.push({ kind: "user", key, text, ...(by ? { by } : {}), ...(carried ? { carried } : {}), ...(attachments.length ? { attachments } : {}) });
        break;
      }
      case "message_received":
        if (typeof d.id === "string") received.set(d.id, { title: typeof d.fromTitle === "string" ? d.fromTitle : "", text: typeof d.text === "string" ? d.text : "" });
        break;
      case "agent_action": {
        const action = typeof d.action === "string" ? (d.action as AgentAction) : undefined;
        const session = typeof d.target === "string" ? d.target : undefined;
        const role: "held" | "withdrawn" | "failed" | "done" = d.held ? "held" : d.withdrawn ? "withdrawn" : d.failed ? "failed" : "done";
        const id = typeof d.id === "string" ? d.id : undefined;
        const item = { kind: "agentAction" as const, key, role, ...(id ? { id } : {}), ...(action ? { action } : {}), ...(session ? { session } : {}), ...(typeof d.approvedBy === "string" ? { approvedBy: d.approvedBy } : {}), ...(role === "failed" && typeof d.message === "string" ? { message: d.message } : {}) };
        const at = id && role !== "held" ? heldAt.get(id) : undefined;
        if (at !== undefined) {
          // the outcome of a request that waited: shown where it was asked (its key and what it was kept), approved, failed
          const was = out[at] as Extract<TranscriptItem, { kind: "agentAction" }>;
          out[at] = { ...item, key: was.key, ...(was.action && !action ? { action: was.action } : {}), ...(was.session && !session ? { session: was.session } : {}) };
          heldAt.delete(id!);
          break;
        }
        // a creation the agent made alone is the `session_spawned` row: once is enough
        if (role === "done" && action === "create") break;
        if (role === "held" && id) heldAt.set(id, out.length);
        out.push(item);
        break;
      }
      case "handoff_decided": {
        // a person refused a request that waited: its row says so
        const at = d.kind === "action" && d.decision === "reject" && typeof d.handoffId === "string" ? heldAt.get(d.handoffId) : undefined;
        if (at !== undefined) {
          out[at] = { ...(out[at] as Extract<TranscriptItem, { kind: "agentAction" }>), role: "refused" };
          heldAt.delete(d.handoffId as string);
        }
        break;
      }
      case "session_spawned":
        if (typeof d.id === "string") out.push({ kind: "agentAction", key, role: "spawned", action: "create", session: d.id });
        break;
      case "spawned":
        if (typeof d.parent === "string") out.push({ kind: "agentAction", key, role: "spawnedBy", session: d.parent, ...(typeof d.onBehalfOf === "string" && d.onBehalfOf ? { onBehalfOf: d.onBehalfOf } : {}) });
        break;
      case "message_sent":
        if (typeof d.id === "string") out.push({ kind: "message", key, id: d.id, title: typeof d.toTitle === "string" ? d.toTitle : "", session: String(d.to ?? ""), ...(d.held ? { held: true } : {}) });
        break;
      case "update": {
        const u = ev.data as Update;
        // what a subagent says or thinks belongs to its own run, not to the conversation
        // "Remote Control connected: …" is the runtime talking, not the model
        const chunk = Array.isArray(u.content) ? undefined : u.content?.text;
        if (u.sessionUpdate === "agent_message_chunk" && chunk && /Remote Control connected/.test(chunk)) {
          streaming = null;
          restart("remote", { kind: "notice", key, title: t("transcriptLib.remoteControl"), url: chunk.match(/https?:\/\/\S+/)?.[0] });
          break;
        }
        if (toolMetaOf(u).parentId && /^(user|agent)_(message|thought)_chunk$/.test(u.sessionUpdate ?? "")) break;
        // what the person wrote elsewhere (the Claude app, through Remote Control) comes back from the agent, not as a `user_prompt`
        if (u.sessionUpdate === "user_message_chunk") {
          streaming = null;
          const text = chunk ?? t("transcriptLib.attachment");
          const id = u.messageId;
          // a picture travels apart from its words, sometimes under another id
          if (relayed && ((id && relayed.id === id) || (chunk === undefined && relayed.seq === ev.seq - 1))) {
            relayed.item.text += `\n${text}`;
            relayed.seq = ev.seq;
          } else {
            relayed = { item: { kind: "user", key, text }, id, seq: ev.seq };
            out.push(relayed.item);
          }
          break;
        }
        if (u.sessionUpdate === "agent_message_chunk" || u.sessionUpdate === "agent_thought_chunk") {
          const kind = u.sessionUpdate === "agent_thought_chunk" ? "thought" : "agent";
          const reuse = streaming && streaming.kind === kind && (!u.messageId || !streamingId || u.messageId === streamingId) ? streaming : null;
          streamingId = u.messageId;
          const cur: Streaming = reuse ?? (kind === "agent" ? { kind: "agent", key, text: "", ts: ev.ts } : { kind: "thought", key, text: "" });
          if (!reuse) {
            streaming = cur;
            out.push(cur);
          }
          if (cur.kind === "agent") cur.ts = ev.ts;
          cur.text += (Array.isArray(u.content) ? undefined : u.content?.text) ?? "";
        } else if (u.toolCallId && compactionOf(u)) {
          let c = compactions.get(u.toolCallId);
          if (!c) {
            streaming = null;
            compactions.set(u.toolCallId, (c = { kind: "compaction", key, id: u.toolCallId, state: "running" }));
            out.push(c);
          }
          Object.assign(c, compactionOf(u), u.status === "completed" ? { state: "done" } : u.status === "failed" ? { state: "failed" } : {});
        } else if (u.sessionUpdate === "tool_call" && u.toolCallId && ev.seq < whole) {
          if (toolMetaOf(u).parentId) break; // a subagent's: its own call is counted
          streaming = null;
          const last = out.at(-1);
          if (last?.kind === "skipped") last.count++;
          else out.push({ kind: "skipped", key, count: 1 });
        } else if (u.sessionUpdate === "tool_call" && u.toolCallId) {
          streaming = null;
          const t: ToolItem = { kind: "tool", key, id: u.toolCallId, title: "", toolKind: "other", status: "pending", diffs: [], children: [], startedAt: ev.ts };
          mergeTool(t, u);
          tools.set(u.toolCallId, t);
          const parentId = toolMetaOf(u).parentId;
          const parent = parentId ? tools.get(parentId) : undefined;
          if (parent) parent.children.push(t);
          else out.push(t);
        } else if (u.sessionUpdate === "tool_call_update" && u.toolCallId) {
          const t = tools.get(u.toolCallId);
          if (t) {
            mergeTool(t, u);
            if (u.status === "completed" || u.status === "failed") t.endedAt = ev.ts;
          }
        } else if (u.sessionUpdate === "plan") {
          streaming = null;
          out.push({ kind: "plan", key, entries: u.entries ?? [] });
        }
        break;
      }
      case "budget_warning":
      case "budget_reached": {
        const used = Number(d.used) || 0, limit = Number(d.limit) || 0;
        const cur = typeof d.currency === "string" ? d.currency : "USD";
        const fmt = (n: number) => new Intl.NumberFormat(formatTag.value, { style: "currency", currency: cur, maximumFractionDigits: 2 }).format(n);
        const scope = t(d.scope === "week" ? "transcriptLib.budgetScopeWeek" : "transcriptLib.budgetScopeSession");
        out.push({ kind: "note", key, text: ev.kind === "budget_warning" ? t("transcriptLib.budgetWarning", { scope, used: fmt(used), limit: fmt(limit) }) : t("transcriptLib.budgetReached", { scope, used: fmt(used), limit: fmt(limit), suffix: t(d.mode === "stop" ? "transcriptLib.budgetStop" : "transcriptLib.budgetWarnOnly") }) });
        break;
      }
      case "auto_approved":
      case "auto_denied": {
        // answered by a workspace rule (the proposal tools of Maalem itself are auto-approved too, without a rule: not shown)
        const r = d.rule as { tool: string; scope: string; action: string } | undefined;
        if (!r) break;
        const tc = d.toolCall as { title?: string | null; kind?: string | null } | undefined;
        out.push({ kind: "note", key, text: t(ev.kind === "auto_approved" ? "transcriptLib.autoApproved" : "transcriptLib.autoDenied", { rule: describeRule(r as never), what: tc?.title ?? tc?.kind ?? t("transcriptLib.action") }) });
        break;
      }
      case "permission": {
        streaming = null;
        const p = ev.data as PermissionEventData;
        const item = {
          kind: "permission" as const,
          key,
          id: p.id,
          title: p.toolCall?.title ?? p.toolCall?.kind ?? t("transcriptLib.action"),
          rawInput: p.toolCall?.rawInput,
          toolKind: p.toolCall?.kind ?? undefined,
          diffs: ((p.toolCall as { content?: ToolContent[] } | undefined)?.content ?? []).flatMap((c) => (c.type === "diff" && c.path ? [{ path: c.path, oldText: c.oldText ?? "", newText: c.newText ?? "" }] : [])),
          options: p.options,
          resolved: false,
        };
        perms.set(p.id, item);
        out.push(item);
        break;
      }
      case "permission_resolved": {
        const p = perms.get(String(d.id));
        if (p) {
          p.resolved = true;
          p.chosen = (d.optionId as string | null) ?? null;
          if (typeof d.reason === "string") p.reason = d.reason;
        }
        break;
      }
      case "turn_changes":
        if (!d.outside) streaming = null;
        out.push({ kind: "changes", key, seq: ev.seq, ts: ev.ts, parts: (d.parts ?? []) as TurnPart[], outside: !!d.outside });
        break;
      case "outside_work": {
        const w = d as Partial<OutsideWork>;
        if (w.name) out.push({ kind: "note", key, text: t(w.branch ? "transcriptLib.outsideOn" : "transcriptLib.outside", { name: w.name, branch: w.branch ?? "" }), tone: "warn" });
        break;
      }
      case "own_turn": // two turns with no prompt between them: what they say are two answers
        streaming = null;
        break;
      case "turn_end":
        streaming = null;
        // a normal end of turn is the absence of activity, not an event worth a line
        if (d.stopReason !== "end_turn") out.push({ kind: "note", key, text: t("transcriptLib.turnEnd", { reason: String(d.stopReason) }) });
        break;
      case "error":
        out.push({ kind: "note", key, text: String(d.message), tone: "error" });
        break;
      case "folders_missing": // why, and what to do, is at the end of the conversation as long as it is so
        out.push({ kind: "note", key, text: t("transcriptLib.foldersMissing", { names: ((d.folders ?? []) as { name?: unknown }[]).map((f) => String(f.name)).join(", ") }), tone: "warn" });
        break;
      case "folders_remade":
        out.push({ kind: "note", key, text: t("transcriptLib.foldersRemade", { names: ((d.names ?? []) as unknown[]).join(", ") }) });
        break;
      case "auth_required": {
        const methods = Array.isArray(d.methods) ? (d.methods as { id?: unknown; name?: unknown }[]).filter((m) => typeof m.id === "string").map((m) => ({ id: String(m.id), name: String(m.name ?? m.id) })) : [];
        out.push({ kind: "note", key, text: t("transcriptLib.authRequired"), tone: "warn", action: "login", logins: methods });
        break;
      }
      case "auth_login": {
        const state = String(d.state) as "started" | "output" | "done" | "failed";
        const text = state === "started" ? t("transcriptLib.loginStarted") : state === "done" ? t("transcriptLib.loginDone") : state === "failed" ? t("transcriptLib.loginFailed", { reason: String(d.text ?? "") }) : String(d.text ?? "");
        if (text) out.push({ kind: "note", key, text, login: state, ...(state === "failed" ? { tone: "error" as const } : {}) });
        break;
      }
      case "interrupted":
        streaming = null;
        out.push(interruptedNote(key, String(d.reason)));
        break;
      case "preview":
        out.push({ kind: "note", key, text: t(d.action === "hide" ? "preview.noteHidden" : "preview.noteShown", { panel: String(d.panel).split(":").pop()!, url: typeof d.url === "string" ? d.url : "" }) });
        break;
      case "session_resumed":
        restart("resumed", { kind: "note", key, text: t("transcriptLib.resumed") });
        break;
      case "imported": {
        const before = d as { entries?: SessionEvent[]; earlier?: number; reduced?: boolean };
        // its numbering is its own: keep its keys apart from this log's
        const own = <T extends TranscriptItem>(i: T): T => ({ ...i, key: `i${i.key}`, ...(i.kind === "tool" ? { children: i.children.map(own) } : {}) });
        if (before.earlier) out.push({ kind: "note", key: `${key}-cut`, text: t("transcriptLib.importedCut") });
        // a whole past conversation that never changes: not read again at every word the agent writes
        const lang = i18n.global.locale.value;
        const read = pasts.get(d)?.lang === lang ? pasts.get(d)!.items : buildTranscript(before.entries ?? [], { foreign: true, ...(before.reduced ? { whole: Infinity } : {}) }).map(own);
        pasts.set(d, { lang, items: read });
        out.push(...read, { kind: "note", key, text: t("transcriptLib.importedEnd") });
        break;
      }
      case "context_lost":
        if (!events.some((e) => e.kind === "user_prompt" || e.kind === "adopted")) break; // nothing was said yet: there was nothing to lose
        out.push({ kind: "note", key, text: t("transcriptLib.contextLost"), tone: "error" });
        break;
    }
  }
  return out;
}
