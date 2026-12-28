/**
 * The extension API of Maalem.
 *
 * An extension is a small module with a daemon half (runs next to the repositories, can start agents and
 * handle messages) and/or a UI half (adds tabs and panels). Both halves are optional and independent:
 * the daemon half is loaded by the daemon, the UI half by the browser, and they talk through one generic
 * message channel (`ext` messages), so the core protocol never has to know about any extension.
 *
 * Everything the app ships with that is not the core (Claude Code as an agent, the Android emulator…)
 * is an extension written against this file.
 */
import type http from "node:http";
import type { BackgroundTask, CiRepo, CiRun, CiStep, ExternalConversation, ExternalSession, QuotaPoolInfo, SettingDef, SpeechState, UserInfo } from "@maalem/protocol";

export type { BackgroundTask, QuotaPoolInfo, SettingDef, UserInfo };
export { ciStateOf } from "@maalem/protocol";
export type { CiJob, CiNote, CiRepo, CiRun, CiState, CiStep } from "@maalem/protocol";

// ---------------------------------------------------------------------------------------------
// Daemon half
// ---------------------------------------------------------------------------------------------

/** How to start an ACP agent: the daemon speaks ACP over the process's stdin/stdout. */
export interface AgentLaunch {
  command: string;
  args: string[];
  /** Added to the daemon's environment. */
  env?: Record<string, string>;
}

/** What an agent provider can call back into. */
export interface AgentHost {
  /** Account quota the agent pushes (shown in the usage popup). */
  reportQuota(pools: QuotaPoolInfo[]): void;
}

/**
 * An agent the user can run sessions with. Anything that speaks ACP qualifies; features that only some
 * agents have (quota, prompt suggestions…) are declared here and simply absent for the others.
 */
export interface AgentProvider {
  /** Stable id, stored with each session. */
  id: string;
  label: string;
  description?: string;
  /** Can it run on this machine right now? (binary installed, signed in…) Default: yes. */
  availability?(): Promise<{ ok: true } | { ok: false; reason: string }>;
  launch(ctx: { cwd: string }): AgentLaunch;
  /**
   * Where this agent keeps its own state (login, settings, caches), so it can still write there when Maalem confines it to the
   * session's worktrees. `~` is the home folder; a trailing `*` also covers files that start with the name (backups).
   */
  confinement?: { writable?: string[] };
  /** Merged into the ACP client capabilities sent in `initialize`. */
  clientCapabilities?: Record<string, unknown>;
  /**
   * Sessions this agent kept on this machine outside Maalem, so they can be listed, adopted and linked. Optional: an agent
   * without it simply has no history page. Only for admins.
   *
   * `kept` is the folder `keep` filled for that session, if any: to use when the agent's own copy is gone (the original wins).
   */
  history?: {
    /** With `since` (ms), only the sessions written to after it. `gone` on the ones of which only a copy made by `prepare` is left. */
    list(since?: number): Promise<ExternalSession[]>;
    /** The conversation of a session, readable while the agent goes on: with `cursor`, only what came after; `all`, from the start. */
    open?(id: string, cursor?: string, all?: boolean, kept?: string): Promise<ExternalConversation>;
    /**
     * Make session `id` resumable by a new session running in `cwd` (before the agent starts), as it is now. Returns the id to resume,
     * better one of its own: under the same one an agent may go on writing in the original. Must not touch the original.
     */
    prepare(id: string, cwd: string, kept?: string): Promise<string>;
    /**
     * What session `id` last ran with, as the agent's own record says: `model` as the agent named it there (not necessarily one of the
     * values of its `model` option), `mode` its permission mode. Either is left out when the record does not tell. Never touches the session.
     */
    lastOptions?(id: string, kept?: string): Promise<{ model?: string; mode?: string }>;
    /** Take back what `prepare` put for `cwd` (`id`: the one it returned): the new session could not be started. Called while `cwd` still exists; never touches the original. */
    discard?(id: string, cwd: string): Promise<void>;
    /**
     * Put in the folder `dir` what it takes to read and resume the session once the agent deleted it, and describe what the copy holds. Called
     * again to bring the copy up to date; when there is nothing newer (the original is gone) the copy stays. An interrupted call must not
     * leave something that would be taken for a good copy, nor may a version that holds no conversation replace one that does. `dir` exists; `meta.json` in it is not yours.
     */
    keep?(id: string, dir: string): Promise<ExternalSession>;
    /** Put the session kept in `dir` back in the agent's own history, unless it is still there: never overwrites. */
    restore?(id: string, dir: string): Promise<void>;
    /** Shell command that goes on with session `id` in the agent's own program, in the folder it ran in. */
    continueCommand?(id: string, cwd: string): string;
    /** Plain text gist of a session (title, first request, last exchanges), a few thousand characters at most. */
    digest(id: string, kept?: string): Promise<string>;
  };
  /**
   * Reads the agent's own convention for naming a tool call and its parent out of the `_meta` of an ACP tool call or update
   * (the core knows no agent's convention; without this, tool names are not known and subagent calls are not nested).
   */
  toolMeta?(meta: unknown): { name?: string; parentId?: string | null };
  /**
   * What a finished tool call published for people to look at (a page, a document): the file it sent and where it now is.
   * Undefined for every other call. The daemon decides whether it takes the file.
   */
  published?(toolName: string, input: unknown, output: string): { file: string; url: string; title?: string } | undefined;
  /**
   * The permission mode that picking this option of a permission request puts the agent in (Claude's "leave plan mode and
   * stop asking"). The daemon refuses such a choice to whoever may not use the mode; without this it cannot tell.
   */
  permissionOptionMode?(optionId: string): string | undefined;
  /**
   * The name and email of the person signed in to this agent on this machine, read locally, to suggest them to the first admin (who
   * confirms). Nothing else of the account, never a token, and never logged. Undefined when nobody is signed in.
   */
  account?(): Promise<{ name?: string; email?: string } | undefined>;
  /**
   * Follows what the agent leaves running when it hands the turn back, from the start of its process to its end (one watch per process).
   * Without it Maalem believes a session is done whenever its turn is over.
   */
  watchBackground?(o: { sessionId: string; cwd: string }): BackgroundWatch;
  /** Account quota: a request to ask for it and a notification the agent pushes (both carry `{ pools }`). */
  quota?: { statusMethod: string; updateMethod: string; supported(agentCapabilities: unknown): boolean };
}

/** What an agent left running, as its provider can tell. */
export interface BackgroundWatch {
  /** Every update of the agent, in order. `ownTurnEnded`: it says that a turn the agent took without a prompt is over. */
  update(update: unknown): { ownTurnEnded?: boolean };
  /** Looks for the ends no update tells of: when a turn ends (`turnEnded`), and now and then while the agent waits. Never throws. */
  refresh(turnEnded?: boolean): Promise<void>;
  tasks(): BackgroundTask[];
}

export interface DaemonContext {
  readonly dataDir: string;
  /** This extension's section of `<data>/config.json` (`extensions.config.<id>`). */
  readonly config: Record<string, unknown>;
  log(message: string): void;
  /** Directories of a session (its worktrees); empty when the session does not exist. */
  sessionDirs(sessionId: string): string[];
  /** The registered repositories (their main checkouts). Extensions must only touch paths that come from here or from `sessionDirs`. */
  repos(): { id: string; name: string; path: string }[];
}

/** One request coming from the UI. */
export interface ExtRequest {
  user: UserInfo;
  /** The workspace the page showed when it sent this (undefined: a script that opened none, which sees everything). */
  workspaceId?: string;
  /** Answer to the client that asked. */
  reply(type: string, data?: unknown): void;
  /** The repositories of the page's workspace. Prefer this to `ctx.repos()` in a handler: another workspace's repositories are not the page's business. */
  repos(): { id: string; name: string; path: string }[];
  /** Directories of a session of the page's workspace; empty for any other session. Prefer this to `ctx.sessionDirs()` in a handler. */
  sessionDirs(sessionId: string): string[];
  /**
   * Delivery bookkeeping for an action that lands a branch (merge, close…) on a forge. If a Maalem session of the page's workspace owns
   * `branch` in repository `repoId`, `check()` throws when that workspace requires green checks before a merge and they are not,
   * and `record()` writes the action to that session's audit log. With no such session both do nothing (a pull request made elsewhere).
   */
  delivery(repoId: string, branch: string): { check(): void; record(action: string, detail?: string): void };
}

/** Where a pull request stands, as a merge decision needs it. */
export interface PullRequestStatus {
  number: number;
  title?: string;
  url: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  head: string;
  base: string;
  /** `skipped`: did not run (skipped, stale, manual): never a pass. */
  checks: { name: string; status: "success" | "failure" | "pending" | "neutral" | "skipped" }[];
  /** null = unknown / still being computed. */
  mergeable: boolean | null;
  approvals: number;
  /** The commit the branch points at (a merge is pinned to it). */
  headSha?: string;
  /** The forge's verdict on merging when it gives one: `clean` = every rule of the target branch is met. */
  mergeState?: string;
  /** Paths the pull request changes; `filesComplete` false when the forge cut the list. */
  files: string[];
  filesComplete: boolean;
}

/** What can be asked often: how a pull request stands, without its files nor its reviews. `mergeable` is false for a conflict only, not for a rule to meet. */
export type PullRequestGlance = Pick<PullRequestStatus, "number" | "url" | "state" | "draft" | "head" | "checks" | "mergeable" | "headSha" | "mergeState" | "title">;

/** A forge's pull requests as the daemon itself uses them (an agent following the pull request its session opened). Acts with the machine's account. */
export interface PullRequestAccess {
  /** The number of this pull request URL when it is one of this forge's, else undefined. */
  numberOf(url: string): number | undefined;
  /** Every call runs for the repository whose checkout is `dir`. */
  status(dir: string, number: number): Promise<PullRequestStatus>;
  /** The same in fewer requests, for what is polled; `status` is asked without it. */
  glance?(dir: string, number: number): Promise<PullRequestGlance>;
  /** `sha`: only if the branch still points there. */
  merge(dir: string, number: number, method: "merge" | "squash" | "rebase", sha?: string): Promise<void>;
  mergeMethods: readonly ("merge" | "squash" | "rebase")[];
  /** Those of them this repository lets one use, when the forge tells. */
  allowedMethods?(dir: string): Promise<("merge" | "squash" | "rebase")[]>;
}

/** What a forge runs on the commits of a repository. Every call runs for the repository whose checkout is `dir`. */
export interface CiAccess {
  /** Which repository of this forge `dir` is a checkout of (two checkouts of one give the same); undefined when it is none of its. */
  place(dir: string): Promise<string | undefined>;
  /** Its open pull requests and its default branch, with their jobs but not their steps: one request, it is polled. */
  repo(dir: string): Promise<Omit<CiRepo, "repos">>;
  /** One of them with the steps of its jobs and what the failed ones say; without `number`, the default branch. */
  run(dir: string, number?: number): Promise<CiRun>;
  /** What a job wrote, or one of its steps. */
  log(dir: string, job: string, step?: CiStep): Promise<string>;
  /** Runs the failed jobs again. Acts with the machine's account. */
  rerun(dir: string, number?: number): Promise<void>;
}

/** Turns speech into text. */
export interface SpeechAccess {
  state(): SpeechState;
  /** Told each time the state changes. */
  watch(told: (s: SpeechState) => void): void;
  /** Fetches what it needs, once. Never throws: the state says how it went. */
  install(): Promise<void>;
  /** Somebody starts to speak: get ready. */
  warm(): void;
  /** Somebody speaks (one channel, `rate` samples a second). `words`: names it may hear, to spell them right. */
  listen(rate: number, words: readonly string[]): SpeechTake;
}

/** What one person says in one go. */
export interface SpeechTake {
  push(samples: Int16Array): void;
  /** What is sure of what was said so far. Asked again and again while the person speaks, one at a time: quick, and steady. */
  soFar(): Promise<string>;
  /** All that was said. */
  all(): Promise<string>;
}

/** An open issue of a forge. Everything in it was written by whoever can open one: never trust it. */
export interface Issue {
  number: number;
  title: string;
  body: string;
  url: string;
}

export interface DaemonContributions {
  agents?: AgentProvider[];
  /** A forge's pull requests, for the daemon's own checks before an agent merges (who may act is the daemon's to decide). */
  pullRequests?: PullRequestAccess;
  /** What runs on a repository's branches and pull requests, for the CI views. */
  ci?: CiAccess;
  /** Writes down what people dictate. The first extension that offers it is used. */
  speech?: SpeechAccess;
  /**
   * The open issues carrying `label` of the repository checked out in `dir`; an empty list when the repository is not on this
   * forge. Recipes started by an issue ask every extension that has this.
   */
  issues?(dir: string, label: string): Promise<Issue[]>;
  /** Settings of this extension, shown in the settings page. Keys must start with `<extension id>.`. */
  settings?: SettingDef[];
  /**
   * Handlers for `{ t: "ext", ext: <id>, type, data }` messages, keyed by `type`.
   * `data` is untrusted input: validate it (zod is available). Throw to report an error to the user.
   */
  handlers?: Record<string, (data: unknown, req: ExtRequest) => void | Promise<void>>;
  /** `GET /api/ext/<id>/<name>` for binary or streaming responses (authenticated). */
  routes?: Record<string, (req: http.IncomingMessage, res: http.ServerResponse, user: UserInfo) => void | Promise<void>>;
  /**
   * Per Preview tab id: does it have something to show for a session working in these folders? A tab whose answer is no is
   * hidden unless the session's agent asks for it; so is a tab without an entry here, or whose detector throws (logged): it
   * waits in the "…" menu until the person opens it. Keep it cheap: it is polled.
   */
  previews?: Record<string, (dirs: string[]) => boolean | Promise<boolean>>;
  dispose?(): void | Promise<void>;
}

export interface DaemonExtension {
  /** Lowercase letters, digits and dashes. */
  id: string;
  name: string;
  version: string;
  description?: string;
  activate(ctx: DaemonContext): DaemonContributions | Promise<DaemonContributions>;
}
export const defineExtension = <T extends DaemonExtension>(e: T): T => e;

// ---------------------------------------------------------------------------------------------
// UI half
// ---------------------------------------------------------------------------------------------

/** A Vue component (kept loose so this package needs no UI dependency). */
export type UiComponent = unknown;

export interface UiApi {
  readonly extensionId: string;
  /** The host's Vue, for extensions that are not bundled with the app (they cannot import "vue" themselves). */
  readonly vue: unknown;
  /** The session shown by the UI. A function so that it stays reactive when called from a component. */
  selectedSessionId(): string | null;
  /** The value in force of a setting (yours or the core's), for the current user and workspace. A function so that it stays reactive. */
  setting<T extends boolean | number | string>(key: string): T | undefined;
  /** The repositories of the current workspace. A function so that it stays reactive when called from a component. */
  workspaceRepos(): { id: string; name: string }[];
  /**
   * Add a view of a session: a tab of the row under its title, when the workspace chose it, else in the row's "More". `adminOnly`: your
   * daemon half refuses it to a member, so a member is not shown the tab. It only hides it: the refusal stays the daemon's.
   */
  previewTab(tab: { id: string; label: string; component: UiComponent; order?: number; adminOnly?: boolean }): void;
  /**
   * Add a tab to the Overview of the workspace. It shows `view`, or `panel` (a compact list) when there is no `view`. On a phone it is in the "More" sheet, where `panel` comes first.
   * `icon` is a name from the host's set (kebab-case: "git-branch", "git-pull-request", "git-merge", "smartphone", "package", "puzzle"…);
   * an unknown name gets a generic icon. `badge` is read reactively: a number is shown on the tab, nothing hides it. `when` is read
   * reactively too: the tab is only there while it answers true (left out: always). Undefined = not known yet: a page already open
   * stays; it is left once the answer is false.
   */
  activityItem(item: { id: string; label: string; icon?: string; order?: number; panel?: UiComponent; view?: UiComponent; badge?: () => number | undefined; when?: () => boolean | undefined }): void;
  /** Show the full `view` of one of this extension's activity items in the main area (default: its first one that has a view). */
  openView(itemId?: string): void;
  /** Send an `ext` message to this extension's daemon half. */
  send(type: string, data?: unknown): void;
  /** Receive `ext` messages of this extension. Returns an unsubscribe function. */
  on(type: string, handler: (data: unknown) => void): () => void;
  toast: { success(message: string): void; error(message: string): void };
}

export interface UiExtension {
  id: string;
  activate(api: UiApi): void;
}
export const defineUiExtension = <T extends UiExtension>(e: T): T => e;

// ---------------------------------------------------------------------------------------------
// What the daemon tells every client
// ---------------------------------------------------------------------------------------------

export interface ExtensionInfo {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** Shipped with the app (true) or loaded from `<data>/extensions/<id>/`. */
  builtin: boolean;
  /** Set when the extension failed to load. */
  error?: string;
  /** URL of the UI module of an external extension. */
  ui?: string;
}
