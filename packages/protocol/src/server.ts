// Server -> client messages (typed, and listed in SERVER_MESSAGE_TYPES so a new one cannot be forgotten).
import type { ErrorCode } from "./errors.js";
import type { RelayLinkStatus } from "./relay.js";
import type { CheckDef } from "./checks.js";
import type { CiRepo, CiRun } from "./ci.js";
import type { SpeechState } from "./speech.js";
import type { ExternalConversation, ExternalSession, FolderChanges, KeptSession, RemoteSessionInfo, SessionLink } from "./history.js";
import type { Recipe } from "./recipes.js";
import type { ApprovalRule } from "./rules.js";
import type { SettingDef, SettingValues } from "./settings.js";
import type { AgentCheckStep, AgentSummary, ApiResult, ApiSpec, ContractVersion, DeliveryItem, ExtensionSummary, HandoffInfo, OutsideWork, PreviewContainer, PreviewPort, QuotaPoolInfo, RepoInfo, ReviewComment, SearchHit, SessionEvent, SessionSummary, TaskInfo, UserInfo, WorkspaceInfo, ReviewCommit } from "./types.js";

/** Every server message type, checked against `ServerMessage` by the compiler: a new message fails the build until it is listed here. */
export const SERVER_MESSAGE_TYPES = {
  sessions: 1, event: 1, events: 1, older: 1, log_earlier: 1, repos: 1, workspaces: 1, quota: 1, tasks: 1, handoffs: 1, rules: 1, recipes: 1, links: 1, history: 1, history_open: 1, remote_sessions: 1, history_done: 1, kept: 1, folder_changes: 1, folder_diff: 1, checks: 1,
  preview: 1, preview_state: 1, ext: 1, extensions: 1, settings: 1, container_logs: 1, api_spec: 1, api_response: 1, web_response: 1, web_ws: 1, me: 1, users: 1, user_token: 1, relay_status: 1, delivery: 1, session_delivery: 1,
  contract: 1, diff: 1, review_diff: 1, agent_check_result: 1, account_hint: 1, clone_result: 1, repo_relocated: 1, created: 1, search_result: 1, files: 1, dir_list: 1, repo_files: 1, ci_list: 1, ci_run: 1, ci_log: 1, voice_state: 1, voice_text: 1, repo_file: 1, file: 1, tool_images: 1, attachment: 1, artifact_content: 1,
  comments: 1, pong: 1, waiting: 1, ui_file: 1, incompatible: 1, error: 1,
} as const satisfies Record<ServerMessage["t"], 1>;

/** What a page may safely hand to its message handler: an object whose `t` is a message type this version knows. */
export function isServerMessage(x: unknown): x is ServerMessage {
  return typeof x === "object" && x !== null && typeof (x as { t?: unknown }).t === "string" && Object.hasOwn(SERVER_MESSAGE_TYPES, (x as { t: string }).t);
}

/**
 * Keys of the Preview panels (`services`, `web`, `api`, `artifacts`, `ext:<extension>:<tab>`): `hidden` have nothing to show here,
 * `shown` were asked for by the agent and win over everything, `useful` are known to have something to show (a port or a
 * container, an extension's detector that said yes). The page offers `shown` and `useful` only (artifacts it judges itself);
 * an older daemon sends no `useful`, and meant "a panel in neither list is shown".
 */
export interface PreviewState {
  hidden: string[];
  shown: string[];
  useful?: string[];
  /** How many servers and containers of the session run right now (an older daemon does not say). */
  running?: number;
  /** Addresses the agent last showed in the Web and API panels. */
  web?: string;
  api?: string;
}

export type ServerMessage =
  | { t: "sessions"; list: SessionSummary[] }
  | { t: "event"; session: string; ev: SessionEvent; replay?: boolean }
  /** Replay in one message: a page that gets thousands of single events recomputes its state after each one. */
  | { t: "events"; session: string; list: SessionEvent[]; replay: true; /** A long log comes in several messages: how many events of it follow this one. */ left?: number; /** Older content was left out: the conversation is whole from this seq on. */ from?: number; /** The part before `from` is still to come (`older`). */ fill?: boolean }
  /** The older part of a `tail` load, after the end of every conversation, in as many messages as it takes (`left`). */
  | { t: "older"; session: string; list: SessionEvent[]; left: number }
  /** Answer to `log_earlier`, in as many messages as it takes (`left`). */
  | { t: "log_earlier"; session: string; list: SessionEvent[]; left: number }
  | { t: "repos"; list: RepoInfo[] }
  | { t: "workspaces"; list: WorkspaceInfo[] }
  | { t: "quota"; pools: QuotaPoolInfo[] }
  | { t: "tasks"; list: TaskInfo[] }
  | { t: "handoffs"; list: HandoffInfo[] }
  | { t: "rules"; list: ApprovalRule[] }
  | { t: "recipes"; list: Recipe[] }
  | { t: "links"; list: SessionLink[] }
  | { t: "remote_sessions"; list: RemoteSessionInfo[] }
  | { t: "history_open"; ref: string; view?: ExternalConversation; error?: string }
  /** The end of a `history_keep` or a `history_restore`: what failed, one by one (`error`: the request as a whole). `command`: goes on with the restored session in the agent's own program. */
  | { t: "history_done"; ref: string; failed: { id: string; error: string }[]; error?: string; command?: string }
  /** Admins only: every kept session, of all agents and workspaces. On `hello`, when it changes, and a few times a second while copies are made (`busy`). */
  | { t: "kept"; list: KeptSession[]; busy?: { done: number; total: number } }
  /** For an external session, only the folders it works in. */
  | { t: "folder_changes"; ref: string; folders: FolderChanges[]; error?: string }
  /** `content`: the file as it is now, to unfold what is around the changes (none when it is gone, binary or too large). */
  | { t: "folder_diff"; ref: string; diff: string; content?: string; error?: string }
  | { t: "history"; agent: string; sessions: ExternalSession[]; recent?: boolean; error?: string }
  | { t: "checks"; list: CheckDef[] }
  | ({ t: "preview_state"; session: string } & PreviewState)
  | { t: "preview"; session: string; mine: PreviewPort[]; others: PreviewPort[]; docker: { ok: true; containers: PreviewContainer[] } | { ok: false; reason: string } }
  /** A message from an extension's daemon half to its UI half. */
  | { t: "ext"; ext: string; type: string; data?: unknown }
  /** Extensions loaded by the daemon and the agents they provide. Sent on connection and when it changes. */
  | { t: "extensions"; list: ExtensionSummary[]; agents: AgentSummary[] }
  /** The registry, and what is set at each scope (the user layer is the receiver's own). */
  | { t: "settings"; schema: SettingDef[]; application: SettingValues; user: SettingValues; workspaces: Record<string, SettingValues> }
  | { t: "container_logs"; session: string; container: string; text: string }
  | { t: "api_spec"; session: string; source: string; spec: ApiSpec }
  /** A `web_request` answered as it arrives: `start` first, then `data` (base64) pieces, then `done`; or `error`. */
  | { t: "web_response"; session: string; id: string; start?: { status: number; statusText: string; headers: [string, string][] }; data?: string; done?: boolean; error?: string }
  | { t: "web_ws"; session: string; id: string; event: "open" | "message" | "close"; data?: string; binary?: boolean; protocol?: string; code?: number; reason?: string }
  | { t: "api_response"; session: string; id: string; result?: ApiResult; error?: string }
  /** `turnsSeenFrom`: turns written before this time count as read for this person (they came before the turn-by-turn review, or before the account). */
  | { t: "me"; user: UserInfo; turnsSeenFrom?: number }
  | { t: "users"; list: UserInfo[] }
  | { t: "user_token"; userId: string; name: string; token: string }
  /** Admins only: this daemon's link to the hosted service. */
  | { t: "relay_status"; status: RelayLinkStatus }
  | { t: "delivery"; taskId: string; items: DeliveryItem[] }
  | { t: "session_delivery"; session: string; items: DeliveryItem[] }
  | { t: "contract"; taskId: string; versions: ContractVersion[] }
  /** What a session changed that the default branch does not have yet, one part per repository (`review_diff` gives a turn, or all since the start). */
  | { t: "diff"; session: string; parts: { mount: string; diff: string; status: string }[]; /** What its agent has left in folders outside the session. */ outside?: OutsideWork[] }
  /** Answers `review_diff`: one part per repository (empty when it has nothing in that scope) and the branch's commits. */
  | { t: "review_diff"; session: string; ref: string; parts: { mount: string; diff: string }[]; commits: ReviewCommit[]; error?: string }
  /** `changed`: files with something the default branch does not have yet ("A" added or untracked, "M" modified), same path spelling as `files`. */
  /** Answer to `account_hint`: what an agent's account says, or nothing. */
  | { t: "account_hint"; id: string; name?: string; email?: string }
  | { t: "agent_check_result"; id: string; agent: string; ok: boolean; steps: AgentCheckStep[]; reply?: string }
  /** Answers a `create` that had a `ref`: the session (the first one of a race), or none when it failed (an `error` says why). */
  | { t: "created"; ref: string; session?: string }
  | { t: "clone_result"; url: string; repoId?: string; error?: string }
  /** Answers `repo_relocate`. `unsure`: nothing was changed, the folder (`path`) does not look like the same repository. */
  | { t: "repo_relocated"; id: string; path?: string; unsure?: true; error?: string }
  | { t: "search_result"; id: string; hits: SearchHit[]; truncated: boolean; error?: string }
  /** `files` is left out when it is the list the page said it has (`known`). `tag` names the list. */
  | { t: "files"; session: string; files?: string[]; tag?: string; changed?: Record<string, "A" | "M"> }
  | { t: "dir_list"; path: string; parent: string | null; home: string; isRepo: boolean; entries: { name: string; isRepo: boolean }[] }
  | { t: "ci_list"; id: string; workspaceId: string; list: CiRepo[] }
  | { t: "ci_run"; id: string; run?: CiRun; error?: string }
  | { t: "ci_log"; id: string; text?: string; error?: string }
  /** Whether people can dictate here: when a page arrives, then each time it changes. */
  | { t: "voice_state"; state: SpeechState }
  /** Answers a part of a recording, to the page that sent it: the text when it was asked for, nothing otherwise (go on). */
  | { t: "voice_text"; id: string; text?: string; error?: string }
  | { t: "repo_files"; repo: string; files: string[]; changed: Record<string, "A" | "M">; /** The branch its folder is on; none on a detached commit. */ branch?: string }
  | { t: "repo_file"; repo: string; path: string; content: string; truncated: boolean; binary: boolean; mime?: string }
  | { t: "file"; session: string; path: string; content: string; truncated: boolean; binary: boolean; mime?: string }
  /** The images of one tool call, asked for when they are shown (events are sent without them, see the daemon's `slim.ts`). */
  | { t: "tool_images"; session: string; toolCallId: string; images: { mime: string; data: string }[] }
  /** One attachment of a prompt (base64), or `found: false` when the daemon no longer has it. */
  | { t: "attachment"; session: string; id: string; found: boolean; mime?: string; data?: string }
  | { t: "artifact_content"; session: string; id: string; type: "html" | "markdown" | "svg"; content: string }
  | { t: "comments"; session: string; list: ReviewComment[] }
  | { t: "pong" }
  /** To a `watch` socket: enough to tell what waits (`turnEnds` = when each session's last turn ended). */
  | { t: "waiting"; sessions: SessionSummary[]; handoffs: HandoffInfo[]; turnEnds: Record<string, number> }
  | { t: "ui_file"; path: string; found: boolean; mime?: string; /** base64 */ data?: string }
  /** Answer to a `hello` whose protocol version is not the daemon's: nothing else is sent to that page. */
  | { t: "incompatible"; server: number; client: number }
  /** `code` says why in a form a page can act on (see errors.ts); an error without one is unexpected. */
  | { t: "error"; message: string; code?: ErrorCode };
