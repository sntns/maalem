import type { SessionEvent, SessionState } from "./index.js";
import type { HeldReason, PeerOrigin } from "./messages.js";
import type { MissingFolder, OutsideWork, TurnPart } from "./types.js";
import type { AttachmentRef } from "./attachments.js";

/** A tool call as the agent describes it; only what Maalem reads is typed. */
export interface EventToolCall {
  toolCallId?: string;
  title?: string | null;
  kind?: string | null;
  rawInput?: unknown;
  locations?: { path?: string }[] | null;
}

export interface EventOption {
  optionId: string;
  name: string;
  kind: string;
}

/** The approval rule that decided (or was shown with) a permission request. */
export interface RuleNote {
  id: string;
  tool: string;
  scope: string;
  action: string;
}

/**
 * What each kind of entry in a session's log carries. The log stays plain JSON on the wire and in SQLite (`SessionEvent`: old data may
 * lack fields), but everything that WRITES an entry goes through `Session.emit` / `Session.note`, which check the payload against this
 * table, and everything that READS one can narrow with `eventAs`.
 * Add a kind here first; `bun run typecheck` then lists what must handle it.
 */
export interface EventPayloads {
  // ---- the agent process and the session itself
  /**
   * `reviewFrom`: by repository, the commit its review starts at when the branch already held work. `carried`: how many uncommitted files came along, when that was asked.
   * `ranWith`: the model and permission mode the session last ran with, as the agent's own record says (what it goes on with, when it may).
   * `unattended`: whoever adopted it may use the modes that stop asking (so a start that failed can still go on in such a mode after a restart).
   */
  adopted: { agent: string; externalId: string; by?: string; reviewFrom?: Record<string, string>; carried?: number; ranWith?: { model?: string; mode?: string }; unattended?: boolean };
  /** The conversation an adopted session had before, for people to read. One event that wraps it, so that no other reader (usage, audit, queue…) takes it for what happened here. */
  imported: { entries: SessionEvent[]; earlier: number };
  /** A page the agent published, a copy of which the daemon kept (`artifact_open` gives it). */
  artifact: { id: string; type: "html" | "markdown" | "svg"; title: string; url: string };
  worktree: { cwd: string; mounts: { name: string; dir: string; branch: string; base: string }[] };
  initialized: { agentInfo: unknown; agentCapabilities: unknown; authMethods: unknown };
  session_created: { acpSessionId: string; modes: unknown; configOptions: unknown };
  session_resumed: { acpSessionId: string | null; via: "resume" | "load"; configOptions: unknown };
  context_lost: { message: string; previous: string | null };
  confinement: { mode: "files" | "off"; engine?: string; writable?: string[]; denyRead?: string[]; network?: "open" };
  state: { state: SessionState };
  mode: { mode?: string };
  agent_log: { text: string };
  agent_exit: { code: number | null; signal: string | null };
  fs_write: { path: string };
  /** An ACP `session/update` notification, as received. */
  update: { sessionUpdate: string; kind?: string | null; status?: string | null; configOptions?: unknown; toolName?: string; parentToolCallId?: string | null };
  error: { message: string };
  /** The agent refused to work until it is signed in again: the ways to do it from Maalem (a person picks one; see `agent_login`). */
  auth_required: { methods: { id: string; name: string; description?: string }[] };
  /** The session could not go on: worktrees it had are gone (nothing was made again; a person decides, see `session_folders`). */
  folders_missing: { folders: MissingFolder[] };
  /** A person had them made again. `moved`: in another place than before, where the agent may not find its conversation. */
  folders_remade: { names: string[]; cwd: string; moved: boolean; by: string; /** The copy of its conversation the agent goes on with there. */ acpSessionId?: string };
  /** A person ran an agent's login on the daemon's machine: what it printed, then how it ended. */
  auth_login: { method: string; state: "started" | "output" | "done" | "failed"; text?: string; by?: string };
  renamed: { from: string; to: string; by: string };
  /** The session got a title without a person naming it: from the first prompt, from the agent, or for a review. */
  titled: { title: string; source: "prompt" | "agent" | "review" };
  suspended: { reason: string; active: boolean; lost?: boolean };
  /**
   * A person gave the session a permission mode (`via`: in the request that started it, by choosing it later, by answering a permission
   * request with an option that switches mode, or `default`: the admins' `sessions.defaultMode` setting it started in; `by` is then
   * `setting:<scope>`, the layer that set it, since settings do not record who wrote them). Only people write it: a mode the agent
   * switches to by itself never does, so it can lower what the session runs in but never raise what was granted (`foldGrantedMode`,
   * `Session.unattended`). `ownerAdmin`: whoever started the session was an active admin then (a grant counts only if they were, and still are).
   */
  mode_granted: { mode: string; by: string; via: "create" | "config" | "permission" | "default"; ownerAdmin?: boolean };
  /** On a session another session's agent started: its parent, `by` = `agent:<parent id>`, the person it acts for, and the idempotency key it gave. */
  spawned: { parent: string; by: string; onBehalfOf: string; key?: string };
  interrupted: { reason: string };
  // ---- turns and prompts
  /** `origin`: the prompt carries messages of other sessions (no person wrote it); see `messages.ts`. */
  /** `attachments`: what was sent with it, named only (the bytes are fetched apart: `attachment`). */
  /** `by` = `agent:<id>`: written by another session's agent (`session_prompt`), for `onBehalfOf`, `hop` steps into a chain between agents. */
  user_prompt: { text: string; by?: string; origin?: PeerOrigin; attachments?: AttachmentRef[]; onBehalfOf?: string; hop?: number };
  /** `quiet`: a turn Maalem itself asked for (the notice after a restart): nothing to tell the person once it is over. */
  turn_end: { stopReason?: string; usage: unknown; quota: unknown; quiet?: boolean };
  /**
   * The agent worked without a prompt, because something it had started came back to it (a subagent, a watch, a wake-up). A `start` with no
   * `end` was taken over by a prompt or cut with the agent's process.
   */
  own_turn: { phase: "start" | "end" };
  /** What changed in the worktrees; `outside`: not during a turn started from Maalem. */
  turn_changes: { parts: TurnPart[]; outside?: boolean };
  /** The turn that just ended worked in another checkout of the repository, which the session's page does not show; told once per folder. */
  outside_work: OutsideWork;
  /** A person read these turns (the seqs of their `turn_changes`), or wants to read them again (`seen: false`); `foldTurnsSeen`. */
  turns_seen: { seqs: number[]; by: string; seen?: false };
  prompt_queued: { id: string; text: string; front?: boolean; by?: string; attachments?: AttachmentRef[]; onBehalfOf?: string; hop?: number };
  prompt_dequeued: { id: string; reason: "sent" | "cancelled"; by?: string };
  prompt_queue_moved: { id: string; to: number };
  // ---- approvals
  permission: { id: string; toolCall?: EventToolCall; options: EventOption[]; rule?: RuleNote };
  permission_resolved: { id: string; optionId: string | null; by?: string; reason?: string };
  auto_approved: { toolCall?: EventToolCall; optionId: string; rule?: RuleNote };
  auto_denied: { toolCall?: EventToolCall; optionId: string; rule?: RuleNote };
  // ---- checks
  check_started: { runId: string; checkId: string; name: string; command: string; mount: string; by?: string };
  check_finished: { runId: string; status: string; exitCode?: number; durationMs?: number; output: string };
  check_override: { mount: string; reason: string; by: string; detail: string };
  // ---- review
  review_comment: { path: string; line: number; side: string; text: string; by: string; proposed?: boolean; turn?: number };
  review_comment_deleted: { path?: string; line?: number; by: string };
  review_comment_status: { path: string; line: number; from: string; status: string; by: string; proposed?: boolean };
  review_requested: { by: string; reviewer: string; agent: string };
  // ---- delivery and coordination
  /** `viaAgent`: the step was asked by that session's agent (`agent:<id>`); `by` stays the person it ran as. */
  delivery: { action: string; mount?: string; by: string; message?: string; title?: string; remote?: string; forge?: string; failed?: boolean; viaAgent?: string };
  /** The session's agent opened a pull request by itself, in a shell (one opened through Maalem is a `delivery`). */
  pull_request: { url: string };
  /**
   * What Maalem did about the CI of the session's pull request, once it was over on that commit. `told`: the agent got the failure;
   * `stopped`: it failed too many times in a row; `merged`; `asked`: a person decides; `refused`: the forge would not merge; `left`:
   * it passed, nothing to do; `blocked`: it passed, and the forge waits for something else before it lets anyone merge.
   */
  ci_followed: { url: string; number: number; sha: string; verdict: "failed" | "passed"; did: "told" | "stopped" | "merged" | "asked" | "refused" | "left" | "blocked"; message?: string };
  race_kept: { by: string; discarded: { id: string; agent: string; title: string }[] };
  handoff_decided: { handoffId: string; kind: string; to?: string; decision: "approve" | "reject"; summary: string; by: string; reason?: string };
  /** On the sender. `id` (the handoff's when it waits), titles and `hop` since the shared thread; `held`: it waits for a person, and why. */
  /** On the session whose agent started another one (`id`); `key` makes a retried creation find it again. */
  session_spawned: { id: string; key: string; by: string; onBehalfOf: string };
  /**
   * On the session whose agent acted on another session (`target`) through Maalem's tools. `held`: the handoff it waits on; `approvedBy`:
   * the person who let it run; `failed` with `message`: it was refused or did not work.
   */
  agent_action: { id: string; action: AgentAction; target?: string; by: string; onBehalfOf: string; held?: string; approvedBy?: string; failed?: boolean; message?: string; /** The pull request, when Maalem itself asked to merge it. */ url?: string; /** The request no longer stands: nobody has to answer. */ withdrawn?: boolean };
  message_sent: { id?: string; to: string; toTitle?: string; toWorkspace?: string; direct: boolean; text: string; hop?: number; held?: HeldReason };
  /** The session's agent showed or hid a Preview panel (tool `preview`). */
  preview: { panel: string; action: "show" | "hide"; url?: string };
  /** On the receiver, when the message is in its inbox. `approvedBy`: a person let it go. */
  message_received: { id?: string; from: string; fromTitle?: string; fromWorkspace?: string; direct: boolean; text?: string; hop?: number; approvedBy?: string };
  task_deleted: { by: string; title?: string };
  budget_warning: BudgetNote;
  budget_reached: BudgetNote;
}

export interface BudgetNote {
  scope: string;
  used: number;
  limit: number;
  currency: string;
  week?: number;
  mode: string;
}

/** What an agent may do to another session through Maalem's tools. */
export type AgentAction = "create" | "prompt" | "stop" | "close" | "deliver" | "pr_merge";

export type EventKind = keyof EventPayloads;
export type EventData<K extends EventKind> = EventPayloads[K];

/** Every known entry, as a discriminated union (`switch (e.kind)` narrows `e.data`). */
export type TypedEvent = { [K in EventKind]: { seq: number; ts: number; kind: K; data: EventData<K> } }[EventKind];

/** The kinds a human action records through `Session.note`: not the agent's or the session's own bookkeeping. */
export type NoteKind = "error" | "auth_login" | "race_kept" | "renamed" | "review_comment" | "review_comment_deleted" | "review_comment_status" | "review_requested" | "turns_seen" | "outside_work" | "delivery" | "pull_request" | "ci_followed" | "task_deleted" | "handoff_decided" | "session_spawned" | "agent_action" | "message_sent" | "message_received" | "preview" | "budget_warning" | "budget_reached";

const KINDS: Record<EventKind, 1> = {
  adopted: 1, imported: 1, artifact: 1, worktree: 1, initialized: 1, session_created: 1, session_resumed: 1, context_lost: 1, confinement: 1, state: 1, mode: 1, agent_log: 1, agent_exit: 1,
  fs_write: 1, update: 1, error: 1, auth_required: 1, auth_login: 1, folders_missing: 1, folders_remade: 1, renamed: 1, titled: 1, suspended: 1, mode_granted: 1, spawned: 1, interrupted: 1, user_prompt: 1, turn_end: 1, own_turn: 1, turn_changes: 1, outside_work: 1, turns_seen: 1, prompt_queued: 1, prompt_dequeued: 1, prompt_queue_moved: 1,
  permission: 1, permission_resolved: 1, auto_approved: 1, auto_denied: 1, check_started: 1, check_finished: 1, check_override: 1, review_comment: 1,
  review_comment_deleted: 1, review_comment_status: 1, review_requested: 1, delivery: 1, pull_request: 1, ci_followed: 1, race_kept: 1, handoff_decided: 1, session_spawned: 1, agent_action: 1, message_sent: 1, message_received: 1, preview: 1,
  task_deleted: 1, budget_warning: 1, budget_reached: 1,
};

export const isEventKind = (kind: string): kind is EventKind => Object.hasOwn(KINDS, kind);

/** The agent starts to work: a prompt, or a turn it takes by itself. */
export const startsTurn = (e: SessionEvent): boolean => e.kind === "user_prompt" || eventAs(e, "own_turn")?.data.phase === "start";
/** The agent is done working: the answer to a prompt, or the end of a turn it took by itself. */
export const endsTurn = (e: SessionEvent): boolean => e.kind === "turn_end" || eventAs(e, "own_turn")?.data.phase === "end";

/** The end of a turn the person is told about ("has finished"). */
export const announcesEnd = (e: SessionEvent): boolean => endsTurn(e) && eventAs(e, "turn_end")?.data.quiet !== true;

/**
 * The entry as its typed form when it has that kind and an object payload, otherwise undefined. The payload is NOT validated field by field:
 * entries written by older versions may lack newer fields, so readers still treat optional-looking fields defensively.
 */
export function eventAs<K extends EventKind>(e: SessionEvent, kind: K): { seq: number; ts: number; kind: K; data: EventData<K> } | undefined {
  return e.kind === kind && typeof e.data === "object" && e.data !== null ? (e as { seq: number; ts: number; kind: K; data: EventData<K> }) : undefined;
}
