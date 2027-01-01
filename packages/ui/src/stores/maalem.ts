import { joinFrames, shown } from "@/lib/frames";
import { UNTITLED, isAdminRole, foldChecks, foldPromptQueue, foldThread, PROTOCOL_VERSION, type OutsideWork, type ReviewCommit, type ReviewScope } from "@maalem/protocol";
import type { AttachmentUpload, PreviewState, AgentSummary, ExtensionSummary, ClientMessage, UserInfo, ServerMessage, QuotaPoolInfo, SessionSummary, SettingScope } from "@maalem/protocol";
import { mobileDetail } from "@/lib/mobile";
import { readPlace, writePlace } from "@/lib/place";
import { errorLevel } from "@/lib/errorlevel";
import { createAttention } from "./slices/attention";
import { createBrowse } from "./slices/browse";
import { createExternal } from "./slices/external";
import { createLink } from "./slices/link";
import { createCi } from "./slices/ci";
import { createVoice } from "./slices/voice";
import { createMachine } from "./slices/machine";
import type { WebReply } from "@/lib/webproxy";
import { createGovernance } from "./slices/governance";
import { createRelay } from "./slices/relay";
import { createReview } from "./slices/review";
import { createTasks } from "./slices/tasks";
import { createWorkspaces, replacementFor } from "./slices/workspaces";
import { createSettings } from "./slices/settings";
import { createSessionLog } from "@/lib/sessionlog";
import { keepSelected, pick, startDraft as newDraft, type Selection } from "@/lib/selection";
import { newestFirst } from "@/lib/sessionmeta";
import { createRpc } from "@/lib/rpc";
import { defineStore } from "pinia";
import { markRaw, computed, ref, watch } from "vue";
import { toast } from "vue-sonner";
import { t } from "@/i18n";
import { buildTranscript } from "@/lib/transcript";
import { byLog } from "@/lib/bylog";
import { checksState } from "@/lib/checkstate";
import { latestSpan, turnSpan } from "@/lib/sessionnow";
import { turnsOf, unreadTurns } from "@/lib/turns";
import { sessionMeta } from "@/lib/sessionmeta";
import { listWorkspace, pruneDrafts } from "@/lib/composerdraft";
import { waitsUnder } from "@/lib/attention";
import { addressWindow, announceWindow, leaveWindow, lookForWindows, openWindow, otherWindows, windowKey } from "@/lib/windows";
import * as extensionHost from "@/extensions/host";

export const useMaalem = defineStore("maalem", () => {
  const connected = ref(false);
  const listedSessions = ref<SessionSummary[]>([]);
  /** The daemon has sent the sessions of this window's workspace. */
  const listed = ref(false);
  const sessions = computed(() => listedSessions.value.map((s) => (s.title === UNTITLED ? { ...s, title: t("session.untitled") } : s)));
  /** The request for a new session the daemon has not answered yet (one at a time), and the last session opened that way. */
  const creating = ref<string | null>(null);
  const createdId = ref<string | null>(null);
  /** Sessions being deleted: out of the list at once, the daemon needs a few seconds for a large worktree. Back if it fails. */
  const removing = ref<ReadonlySet<string>>(new Set());
  const selectedId = ref<string | null>(null);
  /** A new session is being written: none is selected, the transcript area shows the new-session view until one is picked or started. */
  const drafting = ref(false);
  // each session's event log, its replay cursor and when its last turn ended (lib/sessionlog.ts)
  // answers that arrive later as separate messages (agent test, clone, search, API request): lib/rpc.ts
  const rpc = createRpc();
  const webListeners = new Set<(m: WebReply) => void>();
  /** The hosted service's preview origin, when this page is served by it: the Web preview then works from anywhere. */
  const previewOrigin = ref<string>();
  /** Which Preview panels each session offers (see lib/preview.ts), and the latest one its agent asked for. */
  const previewStates = ref<Record<string, PreviewState>>({});
  const agentPreview = ref<{ session: string; panel: string; action: "show" | "hide"; url?: string }>();
  const log = createSessionLog();
  const { events, lastTurnEnd, cursors, incoming, partial, older, unfilled } = log;
  /** What each session's agent has left in folders its page does not show. */
  const outside = ref<Record<string, OutsideWork[]>>({});
  const diffs = ref<Record<string, { mount: string; diff: string; status: string }[]>>({});
  /** Sessions an agent kept on the daemon's machine, by agent id (admin only). */
  /** Names the list of files the page has of each session, so that it is not sent again unchanged. */
  const fileTags: Record<string, string> = {};
  // workspaces: a named set of repositories; the sidebar, tasks and new sessions are scoped to the current one
  // The workspace belongs to the window, as in VS Code: the address (?w=) wins, then this tab's own choice,
  // then the last one used anywhere (which only seeds a new window).
  const { repos, workspaces, workspacesLoaded, workspaceId, workspace, wsRepos, createWorkspace, setWorkspaces, renameWorkspace, deleteWorkspace, addWorkspaceRepo, removeWorkspaceRepo, listDirs, addRepo, removeRepo } = createWorkspaces({
    send,
    // The address (?w=) wins, then this tab's own choice, then the last one used anywhere (which only seeds a new window).
    initial: new URLSearchParams(location.search).get("w") ?? sessionStorage.getItem("maalem.workspace") ?? localStorage.getItem("maalem.workspace"),
  });
  const { tasks, handoffs, delivery, sessionDelivery, inspectSessionDelivery, setSessionDelivery, contracts, wsTasks, taskOf, createTask, updateTask, deleteTask, setSessionTask, setTaskOrder, pendingHandoffs, decideHandoff, saveContract, inspectDelivery, deliver, setTasks, setHandoffs, setDelivery, setContract } = createTasks({ send, workspace });
  const wsSessions = computed(() => newestFirst(sessions.value.filter((s) => s.workspaceId === workspace.value?.id && !removing.value.has(s.id))));
  watch(workspace, (w) => (document.title = w ? `${w.name} — Maalem` : "Maalem"), { immediate: true });

  // where the person was before a reload (lib/place.ts); the session is taken once the list has it
  const place = readPlace(sessionStorage, localStorage, new URLSearchParams(location.search).get("w") ?? sessionStorage.getItem("maalem.workspace"));
  let wanted = place.session;
  mobileDetail.value = place.detail ?? false;
  /** Applies a selection decided by lib/selection.ts. */
  const setSelection = (s: Selection) => {
    if (selectedId.value !== s.selectedId) selectedId.value = s.selectedId;
    drafting.value = s.drafting;
    wanted = s.wanted;
  };
  // keep a selected session that belongs to the current workspace (none while a new one is written)
  watch([workspace, sessions, removing], () => setSelection(keepSelected({ selectedId: selectedId.value, drafting: drafting.value, wanted }, wsSessions.value)));
  /** What the main panel shows: the selected session, a task page, or the repository list. */
  const view = ref<{ kind: "session" } | { kind: "overview" } | { kind: "task"; id: string } | { kind: "tasks" } | { kind: "messages" } | { kind: "repos"; repo?: string; path?: string } | { kind: "ci"; repo?: string; number?: number } | { kind: "workspace"; section?: string } | { kind: "settings"; scope?: "user" | "application" } | { kind: "race"; id: string } | { kind: "usage" } | { kind: "team" } | { kind: "help" } | { kind: "history" } | { kind: "external"; agent: string; id?: string; resume?: boolean } | { kind: "ext"; key: string } | { kind: "audit"; scope: { session: string } | { task: string } }>({ kind: "session" });
  if (place.view) view.value = place.view as typeof view.value;
  watch([selectedId, view, mobileDetail], () => writePlace({ session: wanted ?? selectedId.value ?? undefined, view: view.value, detail: mobileDetail.value }, sessionStorage, localStorage, workspace.value?.id), { deep: true });
  // accounts
  const auth = ref<"checking" | "anonymous" | "daemons" | "ready">("checking");
  const relaySlice = createRelay({ send });
  const { relay, relayLink, connectRelay, disconnectRelay, refreshDaemons } = relaySlice;
  const me = ref<UserInfo>();
  const users = ref<UserInfo[]>([]);
  const isAdmin = computed(() => isAdminRole(me.value?.role));
  let link: ReturnType<typeof createLink> | undefined;
  /** A token just issued by the server (shown once to the admin who asked, or to oneself after a rotation). */
  const issued = ref<{ userId: string; name: string; token: string }>();
  // Read-only code browsing (per session): file list, which file is open, and its last known content.
  const files = ref<Record<string, string[]>>({});
  // preview: what the session produced
  const { settingSchema, settingsApp, settingsUser, settingsWs, setting, setSetting } = createSettings({ send, workspace });

  // extensions loaded by the daemon, and the agents they provide
  const extensions = ref<ExtensionSummary[]>([]);
  const agents = ref<AgentSummary[]>([]);
  extensionHost.connect({ send: (ext, type, data) => send({ t: "ext", ext, type, data }), selectedSessionId: () => selectedId.value, setting: (key) => setting(key), workspaceRepos: () => wsRepos.value.map((r) => ({ id: r.id, name: r.name })), showView: (key) => { view.value = { kind: "ext", key }; } });
  const { previews, containerLogs, apiSpecs, dirListing, repoFiles, repoContent, changedFiles, fileContent, fileKey, refreshRepo, loadRepoFile, repoFile, loadSessionFile, sessionFile, scanPreview, dockerLogs, dockerAction, loadApi, apiRequest, toolImages, loadToolImages, attachmentData, loadAttachment, published, openArtifact } = createBrowse({ send, selectedId, rpc });

  const { reviewLeft, seenTurns, turnsSeenFrom, markTurnsSeen, unseenTurns, defaultReviewTarget, pinReviewScope, reviewScope, setReviewScope, sessionComments, openComments, proposedComments, addComment, removeComment, setCommentStatus, startReview, sendReview, setComments } = createReview({ send, selectedId, events, me, turns: () => turns.value });


  link = createLink({
    rpc,
    relay: relaySlice,
    auth,
    connected,
    me,
    previewOrigin,
    onMessage,
    onOpen: syncScope,
    onLost: () => log.giveUpEarlier(),
    openWorkspace,
    createWorkspace,
  });
  const { incompatible, unreachable, loginError, login, logout, init, chooseDaemon, switchDaemon, createWorkspaceOn, leaveDaemon, retryConnection, currentDaemon, route, remoteName, isRemote, linkHealth } = link;
  // the connection dropped: what was asked may never have arrived, and its answer went to the old socket. The list that comes with the next one says what is true
  watch(connected, (on) => {
    if (on) return;
    removing.value = new Set();
    if (creating.value) rpc.answer(creating.value, undefined);
  });
  const { externalSessions, setHistory, withHistory, historyAgent, loadHistory, recentExternal, loadRecent, showExternal, kept, keeping, wsKept, recover, forgetKept, restoreKept, openExternal, folderChanges, folderDiff } = createExternal({ send, rpc, connected, isAdmin, agents, workspace, showView: (v) => (view.value = v) });
  const { checkAgent, accountHint, cloneRepo, relocateRepo, search } = createMachine({ send, rpc });
  const { speech, warmSpeech, installSpeech, writeDown } = createVoice({ send, rpc, connected: () => connected.value });
  const { ciRepos, loadCi, ciRun, rerunCi, ciLog } = createCi({ send, rpc, workspaceId: computed(() => workspace.value?.id) });
  const selected = computed(() => sessions.value.find((s) => s.id === selectedId.value) ?? null);
  const meta = computed(() => sessionMeta(events[selectedId.value ?? ""] ?? []));
  /** The account's usage limits, as last read from (or pushed by) the agent. */
  const quota = ref<QuotaPoolInfo[] | null>(null);
  const fetchQuota = () => selectedId.value && send({ t: "quota_status", session: selectedId.value });
  const setConfig = (configId: string, value: string | boolean) => selectedId.value && send({ t: "session_config", session: selectedId.value, configId, value });
  const transcript = computed(() => buildTranscript(log.events[selectedId.value ?? ""] ?? [], { whole: log.partial[selectedId.value ?? ""] }));
  /**
   * The selected session's turns, for the turn-by-turn review (lib/turns.ts). A long session's first load leaves out only the detail
   * of older actions (`partial`), never the prompts, the answers nor the turns: the numbers do not depend on what was loaded.
   */
  const turns = computed(() => turnsOf((selected.value?.mounts.length ?? 0) > 1, transcript.value));
  const { attention, everywhere, markSeen, turnOffered, markOffered, notificationOpened, countsOf, elsewhere, openElsewhere, answer } = createAttention({ send, relay: relaySlice, auth, connected, currentDaemon, sessions, wsSessions, handoffs, tasks, workspaces, workspace, selectedId, view, lastTurnEnd, setting, openWorkspace, switchDaemon });
  /** The last turn of each session that ended while this page was open. */
  const liveTurn = ref<Record<string, number>>({});
  const unreadIn = byLog((events, me: string, from: number) => unreadTurns(events, me, from));
  /** How many turns this person has left to read in a listed session (0 for a reviewer's); read again only when its log grew. */
  function unreadTurnsOf(s: { id: string; reviewOf?: string }): number {
    const events = log.events[s.id];
    return !me.value || s.reviewOf || !events?.length ? 0 : unreadIn(s.id, events, me.value.id, turnsSeenFrom.value);
  }
  const checksIn = byLog((events) => foldChecks(events)), spanIn = byLog(turnSpan);
  /** The last result of each check in a listed session, and what they come to. */
  const checksOf = (s: { id: string }) => (log.events[s.id]?.length ? checksIn(s.id, log.events[s.id]!) : []);
  const checkStateOf = (s: { id: string }) => checksState(wsChecks.value, checksOf(s));
  /** When a listed session's current or last turn began and ended: from the list, or from the log when it is ahead of it. */
  const spanOf = (s: SessionSummary) => latestSpan(s, log.events[s.id]?.length ? spanIn(s.id, log.events[s.id]!) : {});
  /** Prompts of the selected session waiting for the agent (see `foldPromptQueue`). */
  const queue = computed(() => foldPromptQueue(events[selectedId.value ?? ""] ?? []));
  const cancelQueued = (id: string) => selectedId.value && send({ t: "prompt_cancel", session: selectedId.value, id });
  const sendQueuedNow = (id: string) => selectedId.value && send({ t: "prompt_now", session: selectedId.value, id });
  const moveQueued = (id: string, to: number) => selectedId.value && send({ t: "prompt_move", session: selectedId.value, id, to });
  const showUsage = () => { view.value = { kind: "usage" }; };
  const { rules, checks, recipes, links, wsRules, addRule, deleteRule, wsRecipes, addRecipe, updateRecipe, deleteRecipe, wsChecks, checkResults, requireChecks, gateFor, runChecks, addCheck, deleteCheck, wsLinks, linksOf, addLink, deleteLink, linkContext, remoteSessions, loadRemoteSessions } = createGovernance({ send, workspace, sessions, events, selectedId, setting });
  const pendingTotal = computed(() => wsSessions.value.reduce((n, s) => n + s.pendingApprovals, 0));
  /** Messages between the workspace's sessions (and with other workspaces), from their logs: the shared thread. */
  const thread = computed(() => foldThread(wsSessions.value.map((s) => ({ session: { id: s.id, title: s.title }, events: log.events[s.id] ?? [] }))));

  function send(msg: ClientMessage) {
    link?.send(msg); // nothing to send to while the store is being set up
  }

  function onMessage(msg: ServerMessage) {
    switch (msg.t) {
      case "incompatible":
        link!.onIncompatible(msg.server, msg.client);
        break;
      case "sessions":
        listedSessions.value = msg.list;
        if (scoped) listed.value = true;
        { const ws = listWorkspace(msg.list); if (ws) pruneDrafts(ws, new Set(msg.list.map((s) => s.id))); } // composer drafts of deleted sessions
        break;
      case "event":
        log.add(msg.session, msg.ev);
        // a turn that ends while the page is open (never one replayed): what may open the Review by itself (lib/turnreview.ts)
        if (!msg.replay && msg.ev.kind === "turn_changes" && !(msg.ev.data as { outside?: boolean } | null)?.outside) liveTurn.value[msg.session] = msg.ev.seq;
        // live only: a replayed history must not reopen panels
        if (msg.ev.kind === "preview") agentPreview.value = { session: msg.session, ...(msg.ev.data as { panel: string; action: "show" | "hide"; url?: string }) };
        break;
      case "events":
        log.replay(msg.session, msg.list, msg.left, msg.from, msg.fill);
        break;
      case "older":
        log.fill(msg.session, msg.list, msg.left);
        break;
      case "log_earlier":
        log.earlier(msg.session, msg.list, msg.left);
        break;
      case "diff":
        diffs.value[msg.session] = msg.parts;
        outside.value[msg.session] = msg.outside ?? [];
        break;
      case "files":
        if (msg.files) {
          files.value[msg.session] = markRaw(msg.files); // tens of thousands of lines in a large repository: replaced as a whole, never watched one by one
          if (msg.tag) fileTags[msg.session] = msg.tag;
        }
        if (JSON.stringify(changedFiles.value[msg.session]) !== JSON.stringify(msg.changed ?? {})) changedFiles.value[msg.session] = msg.changed ?? {};
        break;
      case "web_response":
      case "web_ws":
        for (const on of webListeners) on(msg);
        break;
      case "file":
        fileContent.value[fileKey(msg.session, msg.path)] = { content: msg.content, truncated: msg.truncated, binary: msg.binary, ...(msg.mime ? { mime: msg.mime } : {}) };
        break;
      case "artifact_content":
        published.value[`${msg.session}/${msg.id}`] = { type: msg.type, content: msg.content };
        break;
      case "tool_images":
        toolImages.value[msg.toolCallId] = msg.images;
        break;
      case "attachment":
        attachmentData.value[`${msg.session}\0${msg.id}`] = { found: msg.found, ...(msg.mime ? { mime: msg.mime } : {}), ...(msg.data ? { data: msg.data } : {}) };
        break;
      case "dir_list":
        dirListing.value = msg;
        break;
      case "agent_check_result": {
        rpc.answer(msg.id, { ok: msg.ok, steps: msg.steps, reply: msg.reply });
        break;
      }
      case "account_hint":
        rpc.answer(msg.id, { ...(msg.name ? { name: msg.name } : {}), ...(msg.email ? { email: msg.email } : {}) });
        break;
      case "created":
        rpc.answer(msg.ref, msg.session);
        break;
      case "clone_result": {
        rpc.answer(msg.url, { repoId: msg.repoId, error: msg.error });
        break;
      }
      case "repo_relocated":
        rpc.answer(`place:${msg.id}`, { ...(msg.path ? { path: msg.path } : {}), ...(msg.unsure ? { unsure: true } : {}), ...(msg.error ? { error: msg.error } : {}) });
        break;
      case "ci_list":
        rpc.answer(msg.id, msg.list);
        break;
      case "ci_run":
        rpc.answer(msg.id, { ...(msg.run ? { run: msg.run } : {}), ...(msg.error ? { error: msg.error } : {}) });
        break;
      case "ci_log":
        rpc.answer(msg.id, { ...(msg.text !== undefined ? { text: msg.text } : {}), ...(msg.error ? { error: msg.error } : {}) });
        break;
      case "voice_state":
        speech.value = msg.state;
        break;
      case "voice_text":
        rpc.answer(msg.id, { ...(msg.text !== undefined ? { text: msg.text } : {}), ...(msg.error ? { error: msg.error } : {}) });
        break;
      case "search_result": {
        rpc.answer(msg.id, { hits: msg.hits, truncated: msg.truncated, error: msg.error });
        break;
      }
      case "repo_files":
        repoFiles.value[msg.repo] = { files: markRaw(msg.files), changed: msg.changed, ...(msg.branch ? { branch: msg.branch } : {}) };
        break;
      case "repo_file":
        repoContent.value[`${msg.repo}\0${msg.path}`] = { content: msg.content, truncated: msg.truncated, binary: msg.binary, ...(msg.mime ? { mime: msg.mime } : {}) };
        break;
      case "ext":
        extensionHost.dispatch(msg.ext, msg.type, msg.data);
        break;
      case "settings":
        settingSchema.value = msg.schema;
        settingsApp.value = msg.application;
        settingsUser.value = msg.user;
        settingsWs.value = msg.workspaces;
        break;
      case "extensions":
        extensions.value = msg.list;
        agents.value = msg.agents;
        void extensionHost.sync(msg.list);
        break;
      case "preview_state":
        previewStates.value[msg.session] = { hidden: msg.hidden, shown: msg.shown, ...(msg.useful ? { useful: msg.useful } : {}), ...(msg.web ? { web: msg.web } : {}), ...(msg.api ? { api: msg.api } : {}), ...(msg.running ? { running: msg.running } : {}) };
        break;
      case "preview":
        previews.value[msg.session] = msg;
        break;
      case "container_logs":
        containerLogs.value[`${msg.session}/${msg.container}`] = msg.text;
        break;
      case "api_spec":
        apiSpecs.value[msg.session] = { source: msg.source, spec: msg.spec };
        break;
      case "api_response":
        rpc.answer(msg.id, { ...(msg.result ? { result: msg.result } : {}), ...(msg.error ? { error: msg.error } : {}) });
        break;
      case "me":
        me.value = msg.user;
        turnsSeenFrom.value = msg.turnsSeenFrom ?? 0;
        break;
      case "users":
        users.value = msg.list;
        break;
      case "relay_status":
        relayLink.value = msg.status;
        break;
      case "user_token":
        issued.value = { userId: msg.userId, name: msg.name, token: msg.token };
        // our own token changed: the cookie is stale, sign in again with the new one
        if (msg.userId === me.value?.id) void link!.login(msg.token);
        break;
      case "session_delivery":
        setSessionDelivery(msg.session, msg.items);
        break;
      case "delivery":
        setDelivery(msg.taskId, msg.items);
        break;
      case "rules":
        rules.value = msg.list;
        break;
      case "checks":
        checks.value = msg.list;
        break;
      case "recipes":
        recipes.value = msg.list;
        break;
      case "links":
        links.value = msg.list;
        break;
      case "remote_sessions":
        remoteSessions.value = msg.list;
        break;
      case "kept":
        kept.value = msg.list;
        keeping.value = msg.busy;
        break;
      case "history_done":
        rpc.answer(msg.ref, { failed: msg.failed, error: msg.error, command: msg.command });
        break;
      case "history_open":
        rpc.answer(msg.ref, { view: msg.view, error: msg.error });
        break;
      case "folder_changes":
        rpc.answer(msg.ref, { folders: msg.folders, error: msg.error });
        break;
      case "review_diff":
        rpc.answer(msg.ref, { parts: msg.parts, commits: msg.commits, error: msg.error });
        break;
      case "folder_diff":
        rpc.answer(msg.ref, { diff: msg.diff, content: msg.content, error: msg.error });
        break;
      case "history":
        setHistory(msg);
        break;
      case "handoffs":
        setHandoffs(msg.list);
        break;
      case "contract":
        setContract(msg.taskId, msg.versions);
        break;
      case "quota":
        quota.value = msg.pools;
        break;
      case "workspaces":
        {
          const made = setWorkspaces(msg.list);
          if (made) {
            openWorkspace(made.id);
            view.value = { kind: "workspace" };
          } else if (workspaceId.value && msg.list.length && !msg.list.some((w) => w.id === workspaceId.value)) void leaveDeletedWorkspace(workspaceId.value);
          link!.createPendingWorkspace();
        }
        break;
      case "repos":
        repos.value = msg.list;
        break;
      case "tasks":
        setTasks(msg.list);
        if (view.value.kind === "task" && !msg.list.some((t) => t.id === (view.value as { id: string }).id)) view.value = { kind: "session" };
        break;
      case "comments":
        setComments(msg.session, msg.list);
        break;
      case "pong":
        break;
      case "ui_file":
        rpc.answer(`ui:${msg.path}`, msg);
        break;
      case "error":
        removing.value = new Set(); // it may be a deletion that failed: show the session again (one still going leaves by itself)
        (errorLevel(msg.code) === "warning" ? toast.warning : toast.error)(msg.message);
        break;
    }
  }

  /** Tells the daemon which workspace this window shows, so it only sends that workspace's sessions and tasks; "" (none known yet) shows no workspace's data. */
  let scoped: string | undefined;
  function syncScope() {
    scoped = workspace.value?.id;
    send({ t: "hello", protocol: PROTOCOL_VERSION, workspaceId: workspace.value?.id ?? "", cursors, focus: selectedId.value ?? wanted, recent: true, tail: true, unfilled: { ...unfilled } });
  }
  watch(() => workspace.value?.id, (id) => {
    if (connected.value && id !== scoped) syncScope();
  });
  const userName = (id?: string) => {
    if (!id) return "";
    if (id.startsWith("agent:")) return t("store.reviewerAgent");
    if (id.startsWith("remote:")) return id.slice(7);
    const key = id.startsWith("user:") ? id.slice(5) : id;
    return users.value.find((u) => u.id === key)?.name ?? t("store.formerMember");
  };
  /** `scope`: the tab to open on (the user tab otherwise). */
  /** A person's settings or the installation's; a workspace's own are on its page. */
  const showSettings = (scope?: SettingScope) => (view.value = scope === "workspace" ? { kind: "workspace" } : scope ? { kind: "settings", scope } : { kind: "settings" });
  const teamAction = (m: Extract<ClientMessage, { t: `user_${string}` }>) => send(m);
  const dismissIssued = () => (issued.value = undefined);

  /** The step the selected session's conversation is at while it has not all arrived (every session has events from its start). */
  const loading = computed<{ step: "connecting" | "sessions" | "waiting" } | { step: "events"; got: number; total: number } | undefined>(() => {
    if (!listed.value) return { step: connected.value ? "sessions" : "connecting" };
    const id = selectedId.value;
    if (!id) return undefined;
    const part = incoming[id];
    if (part) return { step: "events", ...part };
    return events[id] ? undefined : { step: connected.value ? "waiting" : "connecting" };
  });

  /** Ask for the older conversation a first load left out. */
  function loadEarlier(session = selectedId.value) {
    if (!session || !connected.value) return;
    const before = log.askEarlier(session);
    if (before !== undefined) send({ t: "log_earlier", session, before });
  }

  function select(id: string) {
    setSelection(pick(id));
    markSeen(id);
    const w = sessions.value.find((s) => s.id === id)?.workspaceId;
    if (w && w !== workspace.value?.id) openWorkspace(w);
    view.value = { kind: "session" };
    mobileDetail.value = true; // phone layout: open the session full screen
    refreshDiff();
  }
  /** Show the new-session view in place of the selected session (full screen on a phone). Nothing is started before the first message. */
  function startDraft() {
    setSelection(newDraft());
    view.value = { kind: "session" };
    mobileDetail.value = true;
  }
  /** Go where a proposal is decided: a message in the shared thread, a contract on its task's page. */
  function openHandoff(h: { id?: string; kind?: string; from: string; to?: string; taskId?: string }) {
    // imported when used: the thread's module reads this store
    if (h.kind === "message") void import("@/lib/thread").then((m) => m.openThread(h.id ?? "")).catch((e) => console.error("could not open the thread", e));
    else if (h.taskId) showTask(h.taskId);
    else select(waitsUnder(h));
  }
  /** Open what waits in a session: its proposal when that is what waits, else the session. */
  function openAttention(sessionId: string) {
    const item = everywhere.value.find((i) => i.sessionId === sessionId);
    const h = item?.kind === "handoff" ? pendingHandoffs.value.find((x) => waitsUnder(x) === sessionId) : undefined;
    if (h) openHandoff(h);
    else select(sessionId);
  }
  // what the worktree holds is not only for the file tree (which may not be on screen): the documents the agent made are offered from it too
  watch([selectedId, connected, () => diffs.value[selectedId.value ?? ""]], () => { if (connected.value) loadFiles(); });
  function loadFiles() {
    const id = selectedId.value;
    if (id) send({ t: "files", session: id, ...(files.value[id] && fileTags[id] ? { known: fileTags[id] } : {}) });
  }
  const reviewDiff = (session: string, scope: ReviewScope, seq?: number) => {
    const ref = rpc.id("d");
    return rpc.expect<{ parts: { mount: string; diff: string }[]; commits: ReviewCommit[]; error?: string }>(ref, 30_000, { parts: [], commits: [], error: t("folders.expired") }, () => send({ t: "review_diff", ref, session, scope, seq }));
  };

  function refreshDiff() {
    if (selectedId.value) send({ t: "diff", session: selectedId.value });
  }
  /** Ends a session and deletes its worktrees, branches and log. */
  const removeSession = (id: string) => {
    if (!connected.value) return void toast.error(t("store.offline")); // the request would be lost, and the session hidden for nothing
    removing.value = new Set([...removing.value, id]);
    send({ t: "close", session: id, remove: true });
  };
  /** Starts a session and opens it once it runs. Resolves to its id, or to undefined when there is none (the error is shown apart). */
  async function createSession(o: { repoIds?: string[]; taskId?: string; repo?: string; prompt?: string; attachments?: AttachmentUpload[]; agent?: string; racers?: { agent: string; model?: string }[]; recipeId?: string; input?: string; adopt?: string; carry?: boolean; options?: Record<string, string | boolean> }) {
    view.value = { kind: "session" };
    if (creating.value || !connected.value) return undefined;
    const into = workspace.value?.id;
    const ref = (creating.value = rpc.id("n"));
    const id = await rpc.expect<string | undefined>(ref, o.adopt ? 600_000 : 120_000, undefined, () => send({ t: "create", ref, workspaceId: into, repoIds: o.repoIds?.length ? o.repoIds : undefined, taskId: o.taskId, repo: o.repo || undefined, prompt: o.prompt || undefined, attachments: o.attachments?.length ? o.attachments : undefined, agent: o.racers ? undefined : o.agent || undefined, racers: o.racers, recipeId: o.recipeId || undefined, input: o.input || undefined, adopt: o.adopt || undefined, carry: o.carry || undefined, options: o.options && Object.keys(o.options).length ? o.options : undefined }));
    creating.value = null;
    if (id && workspace.value?.id === into) {
      select(id);
      createdId.value = id;
    }
    return id;
  }
  /** Ends a race: this session stays, the other racers and their worktrees are removed. */
  const keepRacer = (session: string) => send({ t: "race_keep", session });
  const raceOf = (raceId: string) => sessions.value.filter((s) => s.raceId === raceId);
  const showRace = (id: string) => { view.value = { kind: "race", id }; };
  /** The Overview of the workspace, on its agents. */
  const showOverview = () => (view.value = { kind: "overview" });
  const showTask = (id: string) => (view.value = { kind: "task", id });
  /** A workspace in a window of its own, the one it has already if any (`lib/windows.ts`); on another daemon through the hosted service. */
  const openWorkspaceWindow = (id: string, daemon = currentDaemon.value) => {
    if (!openWindow(id, daemon)) toast.error(t("workspaceSelect.windowRefused"));
  };
  // the window's address and lock say what it shows, so only the page on screen writes them: another daemon's may cover this one (lib/frames.ts)
  watch([() => workspace.value?.id, currentDaemon, shown], ([id, daemon, onScreen]) => {
    if (!onScreen) return leaveWindow();
    if (id) addressWindow(id, daemon);
    announceWindow(id ? windowKey(id, daemon) : undefined);
  }, { immediate: true });
  /** The Workspace page, on one of its sections (`lib/workspacepage.ts`), or its overview. */
  const showWorkspace = (section?: string) => (view.value = section ? { kind: "workspace", section } : { kind: "workspace" });
  function openWorkspace(id: string) {
    workspaceId.value = id;
    sessionStorage.setItem("maalem.workspace", id);
    localStorage.setItem("maalem.workspace", id);
    const url = new URL(location.href);
    url.searchParams.set("w", id);
    history.replaceState(history.state, "", url);
    if (selectedId.value && sessions.value.find((s) => s.id === selectedId.value)?.workspaceId !== id) selectedId.value = null;
    if (view.value.kind === "task") view.value = { kind: "session" };
  }
  /** This window's workspace is gone: it takes one that no other window shows, if any. */
  async function leaveDeletedWorkspace(gone: string) {
    await lookForWindows();
    if (workspaceId.value !== gone) return; // the person chose one meanwhile
    const next = replacementFor(workspaces.value, (id) => otherWindows.value.has(windowKey(id, currentDaemon.value)));
    if (next) openWorkspace(next.id);
  }
  /** A session's title; with its repositories ("Login [back+front]") where the workspace has several. */
  const sessionLabel = (id?: string) => {
    const s = sessions.value.find((x) => x.id === id);
    if (!s) return id ?? "?";
    return wsRepos.value.length > 1 ? `${s.title} [${s.mounts.map((m) => m.name).join("+")}]` : s.title;
  };
  function prompt(text: string, attachments: AttachmentUpload[] = []) {
    if (selectedId.value) send({ t: "prompt", session: selectedId.value, text, ...(attachments.length ? { attachments } : {}) });
  }
  /** The remote Web preview listens to the daemon's answers to its requests. */
  function listenWeb(on: (m: WebReply) => void) {
    webListeners.add(on);
    return () => webListeners.delete(on);
  }
  function decide(permissionId: string, optionId: string | null) {
    if (selectedId.value) send({ t: "permission", session: selectedId.value, id: permissionId, optionId });
  }
  /** Make a session's missing worktrees again, then resume it. */
  const remakeFolders = (session: string) => send({ t: "session_folders", session });
  function resume() {
    if (selectedId.value) send({ t: "resume", session: selectedId.value });
  }
  /** Sign the selected session's agent in again (admins), with one of the logins it offered. */
  function agentLogin(method: string) {
    if (selectedId.value) send({ t: "agent_login", session: selectedId.value, method });
  }
  /** Set while the title of this session is being edited in the session header. */
  const renaming = ref<string | null>(null);
  function renameSession(id: string, title: string) {
    send({ t: "session_rename", session: id, title });
  }
  function cancel() {
    if (selectedId.value) send({ t: "cancel", session: selectedId.value });
  }

  // another daemon's page, or this one, may ask to come here without a load (lib/frames.ts)
  joinFrames((workspaceId, session) => {
    if (workspaceId) openWorkspace(workspaceId);
    link!.createPendingWorkspace();
    if (session) notificationOpened.value = { session };
  });

  return { speech, warmSpeech, installSpeech, writeDown, ciRepos, loadCi, ciRun, rerunCi, ciLog, showOverview, reviewLeft, checksOf, checkStateOf, spanOf, unreadTurnsOf, thread, liveTurn, turnOffered, markOffered, turns, seenTurns, turnsSeenFrom, markTurnsSeen, unseenTurns, defaultReviewTarget, pinReviewScope, partial, older, unfilled, loadEarlier, reviewScope, setReviewScope, reviewDiff, previewStates, agentPreview, previewOrigin, listenWeb, toolImages, loadToolImages, published, openArtifact, openHandoff, openAttention, notificationOpened, withHistory, kept, keeping, wsKept, recover, forgetKept, restoreKept, recentExternal, loadRecent, showExternal, openExternal, folderChanges, folderDiff, creating, createdId, removeSession, route, remoteName, isRemote, linkHealth, agentLogin, incompatible, workspacesLoaded, links, renaming, renameSession, wsLinks, linksOf, externalSessions, loadHistory, addLink, deleteLink, linkContext, remoteSessions, loadRemoteSessions, checkAgent, accountHint, cloneRepo, relocateRepo, search, showUsage, wsRecipes, addRecipe, updateRecipe, deleteRecipe, startReview, proposedComments, send, keepRacer, raceOf, showRace, wsChecks, checkResults, requireChecks, gateFor, runChecks, addCheck, deleteCheck, wsRules, addRule, deleteRule, queue, cancelQueued, sendQueuedNow, moveQueued, attention, markSeen, settingSchema, settingsApp, settingsUser, settingsWs, setting, setSetting, showSettings, extensions, agents, openWorkspaceWindow, meta, quota, fetchQuota, setConfig, workspaces, workspace, wsRepos, wsSessions, wsTasks, showWorkspace, openWorkspace, createWorkspace, renameWorkspace, deleteWorkspace, addWorkspaceRepo, removeWorkspaceRepo, dirListing, listDirs, repoFiles, refreshRepo, loadRepoFile, repoFile, loadSessionFile, sessionFile, previews, containerLogs, apiSpecs, scanPreview, dockerLogs, dockerAction, loadApi, apiRequest, changedFiles, historyAgent, auth, unreachable, relay, relayLink, connectRelay, disconnectRelay, chooseDaemon, leaveDaemon, retryConnection, currentDaemon, switchDaemon, countsOf, elsewhere, openElsewhere, answer, createWorkspaceOn, refreshDaemons, loginError, me, users, issued, login, logout, userName, isAdmin, teamAction, dismissIssued, delivery, sessionDelivery, inspectSessionDelivery, inspectDelivery, setTaskOrder, deliver, handoffs, contracts, pendingHandoffs, decideHandoff, saveContract, sessionLabel, repos, tasks, view, showTask, addRepo, removeRepo, createTask, updateTask, deleteTask, setSessionTask, taskOf, connected, sessions, selectedId, selected, events, diffs, outside, files, sessionComments, openComments, addComment, removeComment, setCommentStatus, sendReview, loadFiles, transcript, pendingTotal, loading, init, select, refreshDiff, createSession, prompt, decide, cancel, resume, remakeFolders, drafting, startDraft, attachmentData, loadAttachment };
});
