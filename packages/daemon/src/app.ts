import { DELIVERY_MODES, isAdminRole, notFound, type DeliveryMode } from "@maalem/protocol";
import type { SiblingDaemon } from "@maalem/protocol";
import type { LinkRequest, LinkSender } from "./daemon-links.js";
import { TriggerService } from "./triggers.js";
import { PullRequests } from "./pull-requests.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { OutsideWork, RepoInfo, ServerMessage, SettingDef, UserInfo, WorkspaceInfo } from "@maalem/protocol";
import { CORE_SETTINGS, endsTurn, PROTOCOL_VERSION, resolveSetting } from "@maalem/protocol";
import type { WebSocket } from "ws";
import { Team } from "./auth.js";
import { BUILTIN, DEFAULT_AGENT } from "./builtin.js";
import { Coordinator } from "./coordination.js";
import { DeliveryService } from "./delivery.js";
import { ExtensionHost, readConfig } from "./extensions.js";
import { git, setHookGuard, repoRootOf } from "./git.js";
import { isGone, relocateRepo, withMissing } from "./missing-folders.js";
import { type ScopeLookup, scopeMessage } from "./scope.js";
import { BudgetService } from "./budgets.js";
import { WorkspaceService } from "./workspaces.js";
import { outsideNow, outsideWork, toldFolders } from "./outside-work.js";
import { Dictation } from "./dictation.js";
import { defaultTips } from "./review-diff.js";
import { ReviewService } from "./review-service.js";
import { KeptSessions } from "./kept-sessions.js";
import { RelayClient, type PeerSocket } from "./relay-client.js";
import { ChecksPolicy } from "./checks-policy.js";
import { Bus, projector, reactor } from "./bus.js";
import type { AgentLauncher } from "./agent-link.js";
import { Session, type SessionServices } from "./session.js";
import { kickOff, planStart, startSessions, type PlanDeps, type StartPlan } from "./start-sessions.js";
import { SpawnSlots, checkRemovable, sessionNodes } from "./agent-actions.js";
import { AgentControl } from "./agent-control.js";
import { Ci } from "./ci.js";
import { branchFacts, unsavedWork } from "./delivery.js";
import type { AgentVia } from "./session.js";
import { lastActivity } from "./session-rules.js";
import { CiFollow, type FollowMode } from "./ci-follow.js";
import { Store, repoNameFromPath } from "./store.js";
import { REPLAY_RECENT, olderBatches, replayBatches } from "./replay.js";
import { slimEvent } from "./slim.js";

/**
 * Everything the daemon holds in memory, and the helpers that read or change it.
 * main.ts owns the network (HTTP, WebSocket); handlers/ own what each client message does; this owns the state.
 */
const MAX_AGENT_COMMENTS = 15;

export interface App {
  port: number;
  defaultRepo: string;
  store: Store;
  /** What every session needs from the daemon around it (agents, rules, budgets, confinement). */
  sessionServices: SessionServices;
  /** The workspace's rules about checks (run on turn end, gate before landing a branch). */
  checksPolicy: ChecksPolicy;
  ci: Ci;
  dictation: Dictation;
  /** Names a person of this page may say: its workspace and its repositories. */
  wordsFor(ws: WebSocket): string[];
  /** The open session that opened this pull request. */
  sessionOfPull(url: string): Session | undefined;
  /** The link to a hosted service (sign-in with GitHub, reaching this daemon from a phone). Off until an admin pairs it. */
  relay: RelayClient;
  /** The network layer says how a page arriving through the service is served (set by `main.ts`). */
  setPeerAttach(fn: (sock: PeerSocket, user: UserInfo) => void): void;
  /** Review comments, sending them to the agent, and asking an agent to review. */
  review: ReviewService<Session, Session>;
  /** The copies of outside sessions a person asked to keep. */
  kept: KeptSessions;
  /** Tells the admins what is kept (or one page, when it says hello). */
  pushKept(only?: WebSocket): void;
  /** The Maalem sessions that are not closed and go on with one of the agent's own, by the agent's id for it. */
  goingOn(agent: string): Map<string, string>;
  team: Team;
  sessions: Map<string, Session>;
  /** Open pages. */
  clients: Set<WebSocket>;
  /** Sockets that only asked what waits on the person (`watch`). */
  watchers: Set<WebSocket>;
  /** Who is behind each open page. */
  who: Map<WebSocket, UserInfo>;
  coordinator: Coordinator;
  delivery: DeliveryService;
  extHost: ExtensionHost;
  /** Set when this start created the first admin. */
  bootstrapToken: string | undefined;

  /** Sends to one page, minus what its workspace scope hides (see scope.ts). */
  send(ws: WebSocket, msg: ServerMessage): void;
  /** The workspace each page opened; absent until its `hello`. */
  scopes: Map<WebSocket, string | undefined>;
  /** Sends a page the sessions, tasks, handoffs and contracts of its workspace, and replays the events it has not seen. */
  syncPage(ws: WebSocket, scope: string | undefined, cursors: Record<string, number>, focus?: string, recent?: boolean, tail?: boolean, unfilled?: Record<string, number>): void;
  broadcast(msg: ServerMessage): void;
  usersNow(): UserInfo[];
  pushUsers(): void;
  settingSchema(): SettingDef[];
  settingsFor(u: UserInfo): ServerMessage;
  pushSettings(only?: { user?: string }): void;
  dropUser(id: string, except?: WebSocket): void;
  pushComments(sid: string): void;
  pushHandoffs(): void;
  pushContract(taskId: string): void;
  pushDelivery(taskId: string, only?: WebSocket): Promise<void>;
  pushSessionDelivery(session: string, only?: WebSocket): Promise<void>;
  pushRepos(): void;
  pushWorkspaces(): void;
  pushTasks(): void;
  pushRules(): void;
  pushChecks(): void;
  pushRecipes(): void;
  pushLinks(): void;
  /** The value in force of a boolean/number/string setting for a workspace (workspace layer over application over default). */
  workspaceSetting<T extends boolean | number | string>(workspaceId: string | undefined, key: string): T | undefined;
  listSessions(): ReturnType<Session["summary"]>[];
  sessionDirs(s: Session): string[];
  previewRelevance(dirs: string[]): Promise<Map<string, boolean>>;
  registerRepo(p: string): Promise<RepoInfo>;
  /** Gives a registered repository whose folder is gone its new one (see `relocateRepo`). */
  moveRepo(id: string, to: string | (() => Promise<string>), anyway: boolean): ReturnType<typeof relocateRepo>;
  /** Workspace rules: create, rename, delete, compose, and the workspace a legacy caller lands in. */
  workspaces: WorkspaceService;
  workspaceFor(repoIds: string[], fallbackName?: string): string;
  workspaceById(id: string): WorkspaceInfo;
  repoById(id: string): RepoInfo;
  /** Starts tracking a session: its events and state changes reach every page. */
  track(s: Session): void;
  /**
   * Starts what `planStart` allowed, as `me` (a race all or nothing), tells every page, then sets the options and sends the first prompt.
   * `onStarted` runs once the sessions exist, before their first prompt; `parentId`/`spawnKey`: they are sub-sessions of that session.
   * `grantBy`: the person who chose the mode (a person's request); an agent's start leaves it out, so the mode is nobody's grant.
   * Shared by the `create` handler and the tools agents use to start sessions.
   */
  startPlanned(plan: StartPlan, me: UserInfo, o: StartOptions): Promise<Session[]>;
  /** What `planStart` reads of the daemon (repositories, tasks, recipes, agents). */
  planDeps(): PlanDeps;
  /** The tools agents use to drive other sessions, and running a request a person approved. */
  agentControl: AgentControl;
  /**
   * Closes a session (`remove`: its worktree and branch too, and it is forgotten) and tells every page. Who may do it is the caller's to
   * check; a session whose sub-sessions still exist is not removed (`checkRemovable`).
   */
  closeSession(s: Session, remove: boolean): Promise<void>;
  /** What a session has left to land, for the pages; the others on the same repository are told when its default branch moved. */
  changesOf(s: Session): Promise<{ parts: Awaited<ReturnType<Session["diff"]>>; outside?: OutsideWork[] }>;
}

export interface StartOptions {
  fail(e: unknown): void;
  onStarted?(started: Session[]): void;
  parentId?: string;
  spawnKey?: string;
  grantBy?: string;
  /** Who the first prompt is from (default: `me`). */
  promptBy?: string;
  /** The first prompt is another session's agent's. */
  via?: AgentVia;
}

/** Failed jobs quoted to the agent: the first ones say enough. */
const FAILED_JOBS = 3;
/** At most this many sessions are brought back at start (each one is an agent process). */
const RESUME_MAX = 8;
/** How often the kept copies of outside sessions are brought up to date. */
const REFRESH_KEPT_MS = 6 * 3_600_000;

export async function createApp(opts: { port: number; defaultRepo: string; /** Starts agents (tests hand in an in-memory one). */ launchAgent?: AgentLauncher }): Promise<App> {
  const store = new Store();
  const sessions = new Map<string, Session>();
  const clients = new Set<WebSocket>();
  const watchers = new Set<WebSocket>();
  /** What each watcher was last told: the session list changes more often than what waits. */
  const told = new WeakMap<WebSocket, string>();
  const tellWatcher = (ws: WebSocket) => {
    const open = listSessions().filter((s) => s.state !== "closed" && !s.reviewOf);
    const turnEnds: Record<string, number> = {};
    for (const s of open) {
      const end = sessions.get(s.id)?.announcedEndAt;
      if (end !== undefined) turnEnds[s.id] = end;
    }
    const text = JSON.stringify({ t: "waiting", sessions: open, handoffs: store.coordination.pendingHandoffs(), turnEnds } satisfies ServerMessage);
    if (told.get(ws) === text) return;
    told.set(ws, text);
    ws.send(text);
  };
  const who = new Map<WebSocket, UserInfo>();
  const team = new Team(store, store.dataDir);
  const bootstrapToken = team.bootstrap(process.env.MAALEM_OWNER?.trim() || os.userInfo().username || "owner");

  const scopes = new Map<WebSocket, string | undefined>();
  const look: ScopeLookup = {
    sessionWorkspace: (id) => sessions.get(id)?.workspaceId,
    taskWorkspace: (id) => store.tasks.workspaceOf(id),
  };
  const send = (ws: WebSocket, msg: ServerMessage) => {
    if (watchers.has(ws)) {
      if (ws.readyState !== ws.OPEN) return;
      if (msg.t === "sessions" || msg.t === "handoffs") tellWatcher(ws);
      // an approval given from a notification that is refused must not look like it worked
      else if (msg.t === "pong" || msg.t === "error") ws.send(JSON.stringify(msg));
      return;
    }
    if (ws.readyState !== ws.OPEN) return;
    const out = scopeMessage(msg, scopes.get(ws), look);
    if (out) ws.send(JSON.stringify(out.t === "event" ? { ...out, ev: slimEvent(out.ev) } : out.t === "events" ? { ...out, list: out.list.map(slimEvent) } : out));
  };
  const syncPage = (ws: WebSocket, scope: string | undefined, cursors: Record<string, number>, focus?: string, recent?: boolean, tail?: boolean, unfilled: Record<string, number> = {}) => {
    scopes.set(ws, scope);
    send(ws, { t: "tasks", list: store.tasks.listTasks() });
    send(ws, { t: "handoffs", list: store.coordination.listHandoffs() });
    send(ws, { t: "rules", list: store.governance.listRules() });
    send(ws, { t: "checks", list: store.governance.listChecks() });
    send(ws, { t: "recipes", list: store.governance.listRecipes() });
    send(ws, { t: "links", list: store.governance.listLinks() });
    for (const t of store.tasks.listTasks()) send(ws, { t: "contract", taskId: t.id, versions: store.coordination.contractVersions(t.id) });
    send(ws, { t: "sessions", list: listSessions() });
    // the session on screen first, then the most recently active ones
    const lastTs = (s: Session) => s.events[s.events.length - 1]?.ts ?? 0;
    const order = [...sessions.values()].sort((a, b) => Number(b.id === focus) - Number(a.id === focus) || lastTs(b) - lastTs(a));
    // older parts a page is still owed: they wait until every session has its end, which is what is looked at
    const owed: [Session, number][] = [];
    for (const sess of order) {
      // another workspace's log would be dropped by `send` anyway: not worth cutting up
      if (scope === undefined || sess.workspaceId === scope) {
        const batches = replayBatches(sess.events, cursors[sess.id] ?? 0, recent ? { recent: REPLAY_RECENT, tail } : {});
        for (const batch of batches) send(ws, { t: "events", session: sess.id, ...batch, replay: true });
        const before = batches[0]?.fill ? batches[0].from : unfilled[sess.id];
        if (before !== undefined) owed.push([sess, before]);
      }
      send(ws, { t: "comments", session: sess.id, list: store.comments.listComments(sess.id) });
    }
    for (const [sess, before] of owed) {
      const batches = olderBatches(sess.events, before);
      for (const b of batches.length ? batches : [{ list: [], left: 0 }]) send(ws, { t: "older", session: sess.id, list: b.list, left: b.left });
    }
  };
  const broadcast = (msg: ServerMessage) => clients.forEach((c) => send(c, msg));
  const usersNow = (): UserInfo[] => {
    const online = new Set([...who.values()].map((u) => u.id));
    return store.users.listUsers().map((u) => ({ ...u, online: online.has(u.id) }));
  };
  const prSession = (s: Session) => ({ id: s.id, events: s.events, recorded: s.mounts.flatMap((m) => store.sessions.getDelivery(s.id, m.name).prUrl ?? []), dirs: [...new Set(s.mounts.map((m) => m.repoRoot))] });
  const pullRequests = new PullRequests({
    sessions: () => (store.closed ? [] : [...sessions.values()].filter((s) => s.state !== "closed" && !s.reviewOf).map(prSession)), // the timer may fire while the daemon stops
    forge: (url) => {
      const found = extHost.pullRequest(url);
      return found && { number: found.number, glance: (dir) => (found.access.glance ?? found.access.status).call(found.access, dir, found.number) };
    },
    record: (id, url) => void sessions.get(id)?.note("pull_request", { url }),
    watched: (id) => !store.closed && (clients.size > 0 || ciFollow.follows(id)),
    looked: (id, pr, look) => void ciFollow.see(id, pr, look),
    changed: () => { if (!store.closed) broadcast({ t: "sessions", list: listSessions() }); }, // the forge may answer while the daemon stops
    log: (m) => console.warn(`maalem: ${m}`),
    now: () => Date.now(),
  });
  const ci = new Ci({ forges: () => extHost.ci(), now: () => Date.now() });
  const ciFollow: CiFollow = new CiFollow({
    session: (id) => {
      const s = store.closed ? undefined : sessions.get(id);
      return s && {
        id, events: s.events, state: s.state, busy: s.busy, hasNext: s.hasNext,
        submit: (text, accepted) => s.submit(text, undefined, [], undefined, accepted),
        note: (data) => s.note("ci_followed", data),
      };
    },
    mode: (id) => workspaceSetting<FollowMode>(sessions.get(id)?.workspaceId, "ci.follow") ?? "off",
    own: async (id, look) => {
      if (sessions.get(id)?.mounts.some((m) => m.branch === look.head)) return true;
      // a branch the agent made itself: its work was pushed from here
      return (await git(look.dir, ["rev-parse", "--verify", "--quiet", `refs/heads/${look.head}`]).catch(() => "")).trim() === look.sha;
    },
    overBudget: (id) => !!budgets.block(sessions.get(id)!),
    failure: async (_id, pr, look) => {
      const at = { dirs: [look.dir], number: pr.number, url: pr.url };
      const run = await ci.run(at);
      const failed = run.jobs.filter((j) => j.state === "failed").slice(0, FAILED_JOBS);
      return Promise.all(failed.map(async (j) => {
        const step = j.steps?.find((x) => x.state === "failed")?.name;
        return { name: j.name, step, notes: j.notes ?? [], log: j.log && (await ci.log(at, j.id, step).catch(() => undefined)) };
      }));
    },
    land: async (id, pr, look) => {
      const did = await agentControl.landFollowed(sessions.get(id)!, { url: pr.url, ...look });
      if (did.did === "merged") {
        pullRequests.due(id);
        setTimeout(() => void pullRequests.tick(), 0); // once this look is over: the page shows it merged
      }
      return did;
    },
    withdraw: (id, url, sha) => ((s) => s && agentControl.withdrawFollowed(s, url, sha))(sessions.get(id)),
    log: (m) => console.warn(`maalem: ${m}`),
    now: () => Date.now(),
  });
  const sessionOfPull = (url: string) => [...sessions.values()].find((s) => s.state !== "closed" && pullRequests.of(prSession(s)).some((p) => p.url === url));
  const listSessions = () =>
    [...sessions.values()].map((s) => {
      const prs = s.state === "closed" ? [] : pullRequests.of(prSession(s)).map((p) => ((stopped) => (stopped ? { ...p, stopped } : p))(ciFollow.stopped(s, p)));
      return { ...s.summary(), ...(prs.length ? { pullRequests: prs } : {}) };
    });
  const sessionDirs = (s: Session) => [...new Set([s.cwd, ...s.mounts.map((m) => m.dir)])];

  const pushComments = (sid: string) => broadcast({ t: "comments", session: sid, list: store.comments.listComments(sid) });
  const pushHandoffs = () => broadcast({ t: "handoffs", list: store.coordination.listHandoffs() });
  const pushContract = (taskId: string) => broadcast({ t: "contract", taskId, versions: store.coordination.contractVersions(taskId) });
  const pushRepos = () => broadcast({ t: "repos", list: withMissing(store.workspaces.listRepos()) });
  const pushWorkspaces = () => broadcast({ t: "workspaces", list: store.workspaces.listWorkspaces() });
  const pushRecipes = () => broadcast({ t: "recipes", list: store.governance.listRecipes() });
  const pushLinks = () => broadcast({ t: "links", list: store.governance.listLinks() });
  const pushChecks = () => broadcast({ t: "checks", list: store.governance.listChecks() });
  const pushRules = () => broadcast({ t: "rules", list: store.governance.listRules() });
  const pushTasks = () => broadcast({ t: "tasks", list: store.tasks.listTasks() });

  const coordinator = new Coordinator({
    store,
    session: (id) => sessions.get(id),
    sessions: () => [...sessions.values()],
    workspaceName: (id) => store.workspaces.listWorkspaces().find((w) => w.id === id)?.name,
    deliveryMode: (w) => {
      const v = workspaceSetting<string>(w, "coordination.delivery");
      return (DELIVERY_MODES as readonly string[]).includes(v ?? "") ? (v as DeliveryMode) : "approve";
    },
    remote: { siblings: (): SiblingDaemon[] => relay.siblings(), request: (daemon: string, req: LinkRequest): Promise<Record<string, unknown>> => relay.request(daemon, req) },
    remoteEnabled: () => workspaceSetting<boolean>(undefined, "coordination.remote") !== false,
    linksChanged: () => pushLinks(),
    taskTitle: (id) => store.tasks.listTasks().find((t) => t.id === id)?.title ?? id,
    control: {
      call: (me, tool, args) => agentControl.call(me, tool, args),
      run: (h, by) => agentControl.run(h, by),
    },
    baseUrl: `http://127.0.0.1:${opts.port}`, // agents are local, whatever interface the UI is served on
    proposeComment: async (reviewer, c) => {
      const target = reviewer.reviewOf ? sessions.get(reviewer.reviewOf) : undefined;
      if (!target) return "The session you review no longer exists.";
      const by = `agent:${reviewer.id}`;
      if (store.comments.listComments(target.id).filter((x) => x.author === by).length >= MAX_AGENT_COMMENTS) return `You already wrote ${MAX_AGENT_COMMENTS} comments: stop here.`;
      // only lines of files the diff touches: a reviewer cannot attach text to arbitrary files
      // (asked for on what was left to land, which can have landed since)
      const parts = [...(await target.diff()), ...(await target.diff("all"))];
      const known = new Set(parts.flatMap((p) => [...p.diff.matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)].map((m) => (target.mounts.length > 1 ? `${p.mount}/${m[2]}` : m[2]!))));
      if (!known.has(c.path)) return `"${c.path}" is not a file of the diff. Files: ${[...known].slice(0, 20).join(", ") || "(none)"}`;
      store.comments.insertComment({ id: randomUUID(), session: target.id, path: c.path, side: c.side, line: c.line, lineText: c.lineText, text: c.text.trim(), status: "proposed", createdAt: Date.now(), author: by });
      pushComments(target.id);
      target.note("review_comment", { path: c.path, line: c.line, side: c.side, text: c.text.slice(0, 500), by, proposed: true });
      return undefined;
    },
    changed: ({ handoffs, contractOf, sessions: sess }) => {
      if (handoffs) pushHandoffs();
      if (contractOf) pushContract(contractOf);
      if (sess) broadcast({ t: "sessions", list: listSessions() });
    },
  });

  const delivery: DeliveryService = new DeliveryService({
    store,
    session: (id) => sessions.get(id),
    tasks: () => store.tasks.listTasks(),
    changed: (taskId, session) => {
      if (taskId) void pushDelivery(taskId);
      void pushSessionDelivery(session);
    },
  });
  const pushDelivery = async (taskId: string, only?: WebSocket) => {
    const items = await delivery.items(taskId).catch(() => []);
    const msg: ServerMessage = { t: "delivery", taskId, items };
    if (only) send(only, msg);
    else broadcast(msg);
  };

  const pushSessionDelivery = async (session: string, only?: WebSocket) => {
    const msg: ServerMessage = { t: "session_delivery", session, items: await delivery.sessionItems(session).catch(() => []) };
    if (only) send(only, msg);
    else broadcast(msg);
  };

  // Extensions: agents and everything else that is not the core (see docs/EXTENSIONS.md).
  const extHost = new ExtensionHost({
    dataDir: store.dataDir,
    sessionDirs: (id) => {
      const s = sessions.get(id);
      return s ? sessionDirs(s) : [];
    },
    repos: () => store.workspaces.listRepos().filter((r) => existsSync(r.path)).map((r) => ({ id: r.id, name: r.name, path: r.path })),
    log: (m) => console.log(`maalem: ${m}`),
  });
  await extHost.load(BUILTIN, await readConfig(store.dataDir));
  extHost.speech()?.watch((state) => broadcast({ t: "voice_state", state }));

  // Settings: the registry is the core's plus the extensions'; the user layer is the receiver's own.
  let schemaOf: { ext: SettingDef[]; all: SettingDef[] } | undefined;
  const settingSchema = (): SettingDef[] => {
    const ext = extHost.settings();
    if (schemaOf?.ext !== ext) schemaOf = { ext, all: [...CORE_SETTINGS, ...ext] };
    return schemaOf.all;
  };
  const workspaceSetting = <T extends boolean | number | string>(workspaceId: string | undefined, key: string): T | undefined => {
    const def = settingSchema().find((d) => d.key === key);
    if (!def) return undefined;
    return resolveSetting(def, { application: store.settings.settingsOf("application", ""), ...(workspaceId ? { workspace: store.settings.settingsOf("workspace", workspaceId) } : {}) }).value as T;
  };
  const settingsFor = (u: UserInfo): ServerMessage => ({ t: "settings", schema: settingSchema(), application: store.settings.settingsOf("application", ""), user: store.settings.settingsOf("user", u.id), workspaces: store.settings.allWorkspaceSettings() });
  const pushSettings = (only?: { user?: string }) => {
    for (const [w, u] of who) if (!only?.user || u.id === only.user) send(w, settingsFor(u));
  };
  /** Close the pages of a user whose token just stopped being valid (not the one that asked, if it is them). */
  const dropUser = (id: string, except?: WebSocket) => {
    for (const [w, u] of who) if (u.id === id && w !== except) w.close(4401, "token changed");
  };

  /** Register a git repository once (by its top-level path); returns the existing entry if already known. */
  async function registerRepo(p: string): Promise<RepoInfo> {
    const root = await repoRootOf(p).catch(() => {
      throw new Error(`not a git repository: ${p}`);
    });
    const known = store.workspaces.listRepos();
    const existing = known.find((r) => r.path === root);
    if (existing) return existing;
    const base = repoNameFromPath(root);
    let name = base;
    for (let i = 2; known.some((r) => r.name === name); i++) name = `${base}-${i}`;
    const repo: RepoInfo = { id: randomUUID().slice(0, 8), name, path: root, createdAt: Date.now() };
    store.workspaces.insertRepo(repo);
    pushRepos();
    pushKept(); // some of them may be in it
    return repo;
  }
  /** Why sessions have folders that are gone, for the pages: after the start, and when a repository got its new place. */
  async function lookForFolders() {
    let any = false;
    for (const s of [...sessions.values()]) any = (await s.lookForFolders().catch(() => false)) || any;
    if (any) broadcast({ t: "sessions", list: listSessions() });
  }
  const moveRepo = async (id: string, to: string | (() => Promise<string>), anyway: boolean) => {
    const r = await relocateRepo(id, to, {
      repos: () => store.workspaces.listRepos(),
      rootOf: repoRootOf,
      mountsOf: (repoId) => [...sessions.values()].flatMap((s) => s.mounts.filter((m) => m.repoId === repoId)),
      move: (repo, path) => {
        store.workspaces.moveRepo(repo.id, repo.path, path);
        for (const s of sessions.values()) for (const m of s.mounts) if (m.repoId === repo.id) m.repoRoot = path;
        pushRepos();
        pushKept(); // some of them may be in it
      },
    }, anyway);
    if (!r.unsure) {
      broadcast({ t: "sessions", list: listSessions() });
      await lookForFolders();
    }
    return r;
  };
  const workspaces = new WorkspaceService({
    listWorkspaces: () => store.workspaces.listWorkspaces(),
    listRepos: () => store.workspaces.listRepos(),
    insertWorkspace: (w) => store.workspaces.insertWorkspace(w),
    addWorkspaceRepo: (id, r) => store.workspaces.addWorkspaceRepo(id, r),
    renameWorkspace: (id, name) => store.workspaces.renameWorkspace(id, name),
    removeWorkspaceRepo: (id, r) => store.workspaces.removeWorkspaceRepo(id, r),
    deleteWorkspace: (id) => store.workspaces.deleteWorkspace(id),
    usage: (id) => ({
      sessions: [...sessions.values()].filter((x) => x.workspaceId === id).map((x) => ({ repoIds: x.mounts.map((m) => m.repoId) })),
      tasks: store.tasks.listTasks().filter((t) => t.workspaceId === id).length,
    }),
    changed: pushWorkspaces,
  });
  const workspaceFor = (repoIds: string[], fallbackName?: string) => workspaces.forRepos(repoIds, fallbackName);
  const workspaceById = (id: string) => workspaces.byId(id);
  const repoById = (id: string): RepoInfo => {
    const r = store.workspaces.listRepos().find((x) => x.id === id);
    if (!r) throw notFound(`unknown repository ${id}`);
    if (!existsSync(r.path)) throw notFound(`the folder ${r.path} no longer exists`);
    return r;
  };

  /**
   * What a session has left to land also changes when the default branch moves, with nothing written in its worktree: a merge or a
   * fetch by one session is told to the others on the same repository.
   */
  const defaultAt = new Map<string, string>();
  async function changesOf(s: Session) {
    // where it is first: if it moves while the changes are read, the next look sees it
    const mounts = s.mounts.filter((m) => !isGone(m));
    const tips = await Promise.all(mounts.map((m) => defaultTips(m.dir)));
    const [parts, outside] = await Promise.all([s.diff(), outsideNow(s.events, takenDirs())]);
    for (const [i, m] of mounts.entries()) {
      const [was, now] = [defaultAt.get(m.repoRoot), tips[i]!];
      defaultAt.set(m.repoRoot, now);
      if (was === undefined || was === now) continue;
      for (const o of sessions.values()) if (o !== s && o.mounts.some((x) => x.repoRoot === m.repoRoot)) scheduleDiff(o);
    }
    return { parts, ...(outside.length ? { outside } : {}) };
  }
  /** Every folder some session works in: what is written there shows on its page. */
  const takenDirs = () => [...sessions.values()].flatMap((s) => s.mounts.map((m) => m.dir));
  // Debounced live diff refresh, so the Review tab follows the agent in real time.
  const diffTimers = new Map<string, NodeJS.Timeout>();
  function scheduleDiff(s: Session, delay = 400) {
    clearTimeout(diffTimers.get(s.id));
    diffTimers.set(
      s.id,
      setTimeout(async () => {
        try {
          broadcast({ t: "diff", session: s.id, ...(await changesOf(s)) });
        } catch {
          /* worktree may be gone */
        }
      }, delay),
    );
  }
  // ---- budgets (see budgets.ts): cost per session and per workspace week
  const checksPolicy = new ChecksPolicy({ defs: (w) => store.governance.listChecks().filter((c) => c.workspaceId === w), setting: (w, k) => workspaceSetting<boolean>(w, k) });
  const review = new ReviewService<Session, Session>({
    comments: { list: (id) => store.comments.listComments(id), insert: (c) => store.comments.insertComment(c), delete: (id, c) => store.comments.deleteComment(id, c), setStatus: (id, ids, st) => store.comments.setCommentStatus(id, ids, st) },
    commentsChanged: pushComments,
    provider: (id) => extHost.provider(id),
    defaultAgent: DEFAULT_AGENT,
    startReviewer: async (target, agent, me, title) => {
      const repos = store.workspaces.listRepos().filter((r) => target.mounts.some((x) => x.repoId === r.id));
      const reviewer = await Session.create(repos, store, sessionServices, { taskId: target.taskId, createdBy: me.id, workspaceId: target.workspaceId, agentId: agent, reviewOf: target.id });
      reviewer.setTitle(title, "review");
      track(reviewer);
      broadcast({ t: "sessions", list: listSessions() });
      broadcast({ t: "events", session: reviewer.id, list: [...reviewer.events], replay: true });
      return reviewer;
    },
  });
  const goingOn = (agent: string) => {
    const open = [...sessions.values()].filter((s) => s.agentId === agent && s.state !== "closed").sort((a, b) => a.createdAt - b.createdAt);
    const own = new Map(store.sessions.listSessions().map((r) => [r.id, r.acp_session_id]));
    const out = new Map<string, string>();
    // one that was started here is the agent's own as well; one that was imported counts by what it was imported from
    for (const s of open) if (own.get(s.id)) out.set(own.get(s.id)!, s.id);
    for (const s of open) if (s.adoptedId) out.set(s.adoptedId, s.id);
    return out;
  };
  const kept = new KeptSessions({
    dir: path.join(store.dataDir, "kept"),
    history: (agent) => extHost.provider(agent)?.history,
    repos: () => store.workspaces.listRepos(),
    workspaceExists: (id) => store.workspaces.listWorkspaces().some((w) => w.id === id),
    goingOn,
    changed: () => pushKept(),
  });
  await kept.load();
  const pushKept = (only?: WebSocket) => {
    // for admins only, by what the account is now: a page keeps the role it had until it says something
    const to = (only ? [only] : [...clients]).filter((c) => isAdminRole(store.users.getUser(who.get(c)?.id ?? "")?.role));
    if (!to.length) return;
    const busy = kept.busy;
    const msg: ServerMessage = { t: "kept", list: kept.list(), ...(busy ? { busy } : {}) };
    for (const c of to) send(c, msg);
  };
  const confinementMode = (s: Session): "off" | "files" => (workspaceSetting<string>(s.workspaceId, "agents.confinement") === "files" ? "files" : "off");
  // the daemon is not confined: in the folders of a confined workspace it runs no hook (see `setHookGuard`)
  setHookGuard((cwd) => [...sessions.values()].some((s) => s.mounts.some((m) => cwd === m.repoRoot || cwd === m.dir || cwd.startsWith(m.dir + path.sep)) && confinementMode(s) === "files"));
  const budgets = new BudgetService({ sessions: () => sessions.values(), setting: workspaceSetting });
  const sessionServices: SessionServices = {
    dataDir: store.dataDir,
    agentFor: (id) => extHost.provider(id),
    mcpServersFor: (id) => [coordinator.mcpServer(id)],
    onQuota: (pools) => broadcast({ t: "quota", pools }),
    rulesFor: (w) => (w ? store.governance.listRules().filter((r) => r.workspaceId === w) : []),
    isOwnTool: (params, toolName) => coordinator.isOwnTool(params, toolName),
    defaultMode: (w) => {
      const mode = workspaceSetting<string>(w, "sessions.defaultMode");
      return mode === "default" ? undefined : mode;
    },
    // settings do not record who wrote them: the grant names the layer the value comes from (both are written by admins only)
    defaultModeBy: (w) => {
      if (w && store.settings.settingsOf("workspace", w)["sessions.defaultMode"] !== undefined) return "setting:workspace";
      return store.settings.settingsOf("application", "")["sessions.defaultMode"] !== undefined ? "setting:application" : undefined;
    },
    confinementMode,
    budgetBlock: (s) => budgets.block(s),
    keptDir: (agent, id) => kept.dirOf(agent, id),
    ...(opts.launchAgent ? { launchAgent: opts.launchAgent } : {}),
  };
  /** Says once per budget and level that it is near or used up, and stops a running turn when the mode is « stop ». */
  function checkBudgets(s: Session) {
    const { notes, stop } = budgets.check(s);
    for (const n of notes) s.note(n.kind, n.data);
    if (stop) s.cancel().catch(() => {});
  }

  const bus = new Bus();
  bus.subscribe(projector({ broadcast, listSessions }));
  bus.subscribe(
    reactor((sid, r) => {
      const s = sessions.get(sid);
      if (!s) return;
      switch (r.do) {
        case "refresh_diff": scheduleDiff(s, r.delay); break;
        case "check_budgets": checkBudgets(s); break;
        case "run_checks": {
          const defs = checksPolicy.runOnTurnEnd(s);
          if (defs.length) s.runChecks(defs).catch((e) => console.warn(`maalem: checks of ${s.id}: ${e instanceof Error ? e.message : e}`));
          break;
        }
        case "look_outside":
          outsideWork(s, takenDirs()).then((l) => l.forEach((w) => { if (!toldFolders(s.events).some((f) => f.dir === w.dir)) s.note("outside_work", w); }), (e) => console.warn(`maalem: folders of ${s.id}: ${e instanceof Error ? e.message : e}`));
          break;
        default: r satisfies never;
      }
    }),
  );

  bus.subscribe((e) => {
    if (e.type !== "session_event") return;
    pullRequests.see(e.session, e.ev);
    if (endsTurn(e.ev) || e.ev.kind === "delivery") pullRequests.due(e.session);
  });

  function track(s: Session) {
    sessions.set(s.id, s);
    s.onTitle = () => bus.publish({ type: "session_title", session: s.id });
    s.onBackground = () => bus.publish({ type: "session_state", session: s.id });
    s.onEvent((ev) => bus.publish({ type: "session_event", session: s.id, ev }));
    s.onState(() => {
      bus.publish({ type: "session_state", session: s.id });
      if (s.state === "idle" && !s.drainQueue()) void coordinator.deliver(s); // the human's queued prompts go first; approved messages from other sessions wait for a free moment
    });
  }

  async function startPlanned(plan: StartPlan, me: UserInfo, o: StartOptions): Promise<Session[]> {
    const { started } = await startSessions(plan, {
      workspaceFor: (ids) => workspaceFor(ids),
      insertTask: (t) => {
        store.tasks.insertTask({ ...t, description: "", status: "open", createdAt: Date.now() });
        pushTasks();
      },
      deleteTask: (id) => {
        store.tasks.deleteTask(id);
        pushTasks();
      },
      create: (c) =>
        Session.create(c.repos, store, sessionServices, {
          taskId: c.taskId, createdBy: me.id, workspaceId: c.workspaceId, agentId: c.agent, raceId: c.raceId, parentId: o.parentId, spawnKey: o.spawnKey,
          adopt: c.adopt ? { id: c.adopt, carry: c.carry, unattended: isAdminRole(me.role) } : undefined,
        }),
      track: (s) => track(s),
      forget: (s) => sessions.delete(s.id),
    }).catch((err) => {
      broadcast({ t: "sessions", list: listSessions() });
      throw err;
    });
    broadcast({ t: "sessions", list: listSessions() });
    for (const sess of started) broadcast({ t: "events", session: sess.id, list: [...sess.events], replay: true });
    if (plan.adopt) pushKept(); // the kept copy says which session goes on with it
    o.onStarted?.(started);
    kickOff(started, plan, o.promptBy ?? me.id, o.fail, o.grantBy, o.via);
    return started;
  }

  async function closeSession(s: Session, remove: boolean): Promise<void> {
    if (remove) checkRemovable(s.id, sessionNodes(sessions.values())); // its sub-sessions' rows need it: archive it instead
    agentControl.expire(s.id); // what its agent asked and still waits is refused: nobody would take the answer
    await s.close(remove);
    if (s.adoptedId) pushKept();
    if (remove) {
      sessions.delete(s.id);
      coordinator.forget(s.id);
      ciFollow.forget(s.id);
      pushHandoffs();
      pushLinks();
      if (s.taskId) void pushDelivery(s.taskId);
    }
    broadcast({ t: "sessions", list: listSessions() });
  }

  const planDeps = (): PlanDeps => ({
    tasks: () => store.tasks.listTasks(), repos: () => store.workspaces.listRepos(), recipes: () => store.governance.listRecipes(),
    workspaceById, registerRepo, defaultRepo: opts.defaultRepo, isThere: (r) => existsSync(r.path), provider: (id) => extHost.provider(id),
  });
  const agentControl = new AgentControl({
    store,
    session: (id) => sessions.get(id),
    sessions: () => [...sessions.values()],
    user: (id) => store.users.getUser(id),
    changed: () => {
      pushHandoffs();
      broadcast({ t: "sessions", list: listSessions() });
    },
    budgetBlock: (s) => budgets.block(s),
    start: async (req, me, o) => startPlanned(await planStart(req, me, planDeps()), me, { ...o, fail: (e) => console.warn(`maalem: first prompt of a sub-session: ${e instanceof Error ? e.message : e}`) }),
    closeSession: (s, remove) => closeSession(s, remove),
    unsavedWork: (s) => Promise.all(s.mounts.map(async (m) => ({ mount: m.name, ...(await unsavedWork(m, s.mounts.map((x) => x.branch))) }))),
    branchFacts: (_s, m) => branchFacts(m),
    checkCommands: (workspaceId) => store.governance.listChecks().filter((c) => c.workspaceId === workspaceId).map((c) => c.command),
    delivery,
    checksPolicy,
    slots: new SpawnSlots(),
    pullRequest: (url) => extHost.pullRequest(url),
  });
  // an agent's request approved but not run when the daemon stopped is never run now: the person may no longer want it
  for (const id of store.coordination.abandonUnfinishedActions("the daemon stopped before it ran: ask again if it is still needed")) console.warn(`maalem: agent request ${id} was approved but never ran`);

  const peerAttach: { fn?: (sock: PeerSocket, user: UserInfo) => void } = {};
  const relay = new RelayClient({
    dataDir: store.dataDir,
    name: os.hostname() || "daemon",
    version: `protocol-${PROTOCOL_VERSION}`,
    workspaces: () => store.workspaces.listWorkspaces().map((w) => ({ id: w.id, name: w.name })),
    accountFor: (id) => {
      const u = store.users.getUser(id);
      return u && !u.revoked ? u : undefined;
    },
    attach: (sock, user) => peerAttach.fn?.(sock, user),
    serveLink: (from: LinkSender, req: LinkRequest): Promise<Record<string, unknown>> => coordinator.serveLink(from, req),
    // the link's state is for admins only: it names the service and shows a pairing code
    onStatus: (status) => {
      for (const c of clients) if (isAdminRole(who.get(c)?.role)) send(c, { t: "relay_status", status });
    },
  });
  const app: App = {
    relay, setPeerAttach: (fn) => void (peerAttach.fn = fn),
    port: opts.port, defaultRepo: opts.defaultRepo, store, sessionServices, checksPolicy, ci, sessionOfPull, review, kept, pushKept, goingOn, team, sessions, clients, who, coordinator, delivery, extHost, bootstrapToken,
    dictation: new Dictation(() => extHost.speech()),
    wordsFor: (ws) => {
      const w = store.workspaces.listWorkspaces().find((x) => x.id === scopes.get(ws));
      return w ? [w.name, ...store.workspaces.listRepos().filter((r) => w.repoIds.includes(r.id)).map((r) => r.name)] : [];
    },
    watchers, send, scopes, syncPage, broadcast, usersNow, pushUsers: () => broadcast({ t: "users", list: usersNow() }), settingSchema, settingsFor, pushSettings, dropUser,
    pushComments, pushHandoffs, pushContract, pushDelivery, pushSessionDelivery, pushRepos, pushWorkspaces, pushTasks, pushRules, pushChecks, pushRecipes, pushLinks, workspaceSetting, listSessions, sessionDirs, previewRelevance: (dirs) => extHost.previewRelevance(dirs),
    registerRepo, moveRepo, workspaces, workspaceFor, workspaceById, repoById, track, startPlanned, closeSession, changesOf, planDeps, agentControl,
  };

  // Bring back every session that was persisted: they start `suspended` (no agent process yet).
  for (const row of store.sessions.listSessions()) track(Session.restore(row, store, sessionServices));
  void lookForFolders();
  // The ones that had an agent running when the daemon stopped come back on their own (workspace setting
  // `sessions.resumeOnStart`), a few at a time and at most `RESUME_MAX`: every one starts an agent process.
  const toResume = [...sessions.values()].filter((s) => s.state === "suspended" && s.wasActiveAtShutdown && !s.reviewOf && !s.mounts.some(isGone) && workspaceSetting<boolean>(s.workspaceId, "sessions.resumeOnStart") !== false);
  toResume.sort((a, b) => lastActivity(b.events) - lastActivity(a.events));
  const due = toResume.slice(0, RESUME_MAX);
  for (const s of due) s.resumeDue = true;
  void (async () => {
    for (const s of due) {
      if (!s.resumeDue) continue; // the daemon is stopping
      s.resumeDue = false;
      await s.resume().catch((e) => console.warn(`could not bring back session ${s.id.slice(0, 8)}: ${e instanceof Error ? e.message : e}`));
    }
  })();
  // beside the sessions that come back, not after them: one whose agent never answers would stop this for good
  const refreshKept = () => void kept.refresh().catch((e) => console.warn(`maalem: ${e instanceof Error ? e.message : e}`));
  refreshKept();
  setInterval(refreshKept, REFRESH_KEPT_MS).unref();
  // recipes that start by themselves (a time of day, a labelled issue)
  const triggers = new TriggerService({
    recipes: () => store.governance.listRecipes(),
    firedAt: (id) => store.governance.recipeFiredAt(id),
    markFired: (id, ts) => store.governance.markRecipeFired(id, ts),
    take: (id, key, ts) => store.governance.takeRecipeRun(id, key, ts),
    runsSince: (id, since) => store.governance.recipeRunsSince(id, since),
    user: (id) => store.users.activeUser(id),
    repos: (w) => workspaceById(w).repoIds.map(repoById),
    issues: (dir, label) => extHost.issues(dir, label),
    start: async (request, by, o) => {
      const plan = await planStart(request, by, planDeps(), o.titleInput);
      // nobody is there: without its mode the prompt is not sent, and that mode, which always asks, takes back what the workspace's default granted
      await startPlanned({ ...plan, ...(o.mode ? { mode: o.mode } : {}) }, by, { grantBy: by.id, fail: (e) => console.warn(`maalem: ${e instanceof Error ? e.message : e}`) });
    },
    defaultMode: (w) => workspaceSetting<string>(w, "sessions.defaultMode"),
    log: (m) => console.warn(`maalem: ${m}`),
    now: () => Date.now(),
  });
  setInterval(() => void triggers.tick(), 60_000).unref();
  // more often than one pull request is asked about: a new one, or one just pushed to, does not wait a minute more
  setInterval(() => void pullRequests.tick(), 15_000).unref();
  // Data from before workspaces: group each session / task under a workspace made of its repositories.
  for (const sess of sessions.values()) if (!sess.workspaceId) sess.setWorkspace(workspaceFor(sess.mounts.map((m) => m.repoId)));
  for (const t of store.tasks.listTasks()) if (!t.workspaceId) store.tasks.setTaskWorkspace(t.id, workspaceFor(t.repoIds));
  if (opts.defaultRepo) await registerRepo(opts.defaultRepo).then((r) => workspaceFor([r.id], r.name)).catch((e) => console.warn(`default repo ignored: ${e instanceof Error ? e.message : e}`));
  return app;
}
