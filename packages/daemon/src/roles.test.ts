import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ClientMessage, type ServerMessage, type UserInfo } from "@maalem/protocol";
import type { WebSocket } from "ws";
import type { AgentLauncher, ClientSide } from "./agent-link.js";
import { createApp, type App } from "./app.js";
import { handlers, type Call } from "./handlers/index.js";
import type { Session } from "./session.js";
import type { StartPlan } from "./start-sessions.js";

// What a member may not do, through the daemon's own handlers: a real store, real repositories and the real extensions;
// the agent is in memory and no port is opened.
const root = realpathSync(mkdtempSync(path.join(tmpdir(), "maalem-roles-")));
const repo = path.join(root, "api");
const before = process.env.MAALEM_DATA;
let app: App;
let agent: ClientSide;
let w = "";
let repoId = "";

const launchAgent: AgentLauncher = (o) => {
  agent = o.client;
  return {
    confinement: { mode: "off" },
    link: {
      initialize: async () => ({ protocolVersion: 1, agentCapabilities: {} }) as never,
      newSession: async () => ({ sessionId: "a1", modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "bypassPermissions", name: "Bypass" }] } }) as never,
      resumeSession: async () => ({}) as never,
      loadSession: async () => ({}) as never,
      setMode: async () => undefined,
      setConfigOption: async () => ({}),
      prompt: () => new Promise(() => {}) as never, // the turn stays open
      cancel: async () => undefined,
      quotaStatus: async () => ({ pools: [] }),
      close: () => o.exited(null, "SIGTERM"),
    },
  };
};

class Page {
  got: ServerMessage[] = [];
  ws = { OPEN: 1, readyState: 1, send: (s: string) => void this.got.push(JSON.parse(s) as ServerMessage), close: () => {} } as unknown as WebSocket;
  constructor(readonly user: UserInfo) {
    app.clients.add(this.ws);
    app.who.set(this.ws, user);
  }
  async ask(raw: object): Promise<void> {
    const m = ClientMessage.parse(raw);
    const s = "session" in m && m.session !== undefined ? app.sessions.get(m.session) : undefined;
    await (handlers[m.t] as (m: unknown, c: Call) => unknown)(m, { app, ws: this.ws, me: this.user, s: s!, fail: (e) => { throw e; }, reply: (x) => app.send(this.ws, x) });
  }
}
let admin: Page;
let member: Page;
let session = "";

const waitFor = async (ok: () => boolean) => {
  for (let i = 0; !ok(); i++) {
    if (i > 400) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

beforeAll(async () => {
  process.env.MAALEM_DATA = path.join(root, "data");
  mkdirSync(repo);
  const git = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.email=t@example.test", "-c", "user.name=t", ...a], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  writeFileSync(path.join(repo, "a.txt"), "one\n");
  git("add", ".");
  git("commit", "-qm", "init");
  app = await createApp({ port: 1, defaultRepo: "", launchAgent });
  admin = new Page(app.store.users.listUsers().find((u) => u.role === "admin")!);
  app.store.users.insertUser({ id: "ana", name: "Ana", role: "member", token: "t" });
  member = new Page(app.store.users.getUser("ana")!);
  repoId = (await app.registerRepo(repo)).id;
  w = app.workspaceFor([repoId], "work");
  await admin.ask({ t: "create", workspaceId: w });
  session = [...app.sessions.keys()][0]!;
  await waitFor(() => app.sessions.get(session)!.state === "idle");
});
afterAll(async () => {
  for (const s of app.sessions.values()) await s.suspend().catch(() => {});
  await app.extHost.dispose();
  app.store.close();
  before === undefined ? delete process.env.MAALEM_DATA : (process.env.MAALEM_DATA = before);
  rmSync(root, { recursive: true });
});

describe("a member", () => {
  test("cannot answer a permission request with a choice that stops the agent asking", async () => {
    const s = app.sessions.get(session)!;
    void s.prompt("plan").catch(() => {});
    await waitFor(() => s.state === "working");
    void agent.permission({ sessionId: "a1", toolCall: { toolCallId: "t1", title: "Leave plan mode" }, options: [{ optionId: "exit-plan-bypass", kind: "allow_always", name: "Bypass" }, { optionId: "allow-once", kind: "allow_once", name: "Yes" }] });
    await waitFor(() => s.state === "waiting-approval");
    const id = s.summary().ask!.id;
    await expect(member.ask({ t: "permission", session, id, optionId: "exit-plan-bypass" })).rejects.toThrow("only an admin");
    await expect(member.ask({ t: "permission", session, id, optionId: "exit-plan-auto" })).rejects.toThrow("did not offer");
    expect(s.state).toBe("waiting-approval");
    await member.ask({ t: "permission", session, id, optionId: "allow-once" });
    expect(s.state).toBe("working");
  });

  test("cannot touch someone else's session, open a folder of the machine or make a workspace", async () => {
    const refused: [object, string][] = [
      [{ t: "session_config", session, configId: "mode", value: "bypassPermissions" }, "only an admin"],
      [{ t: "session_folders", session }, "only the person who started"],
      [{ t: "repo_relocate", id: repoId, path: root }, "only an admin"],
      [{ t: "close", session }, "only the person who started"],
      [{ t: "close", session, remove: true }, "only the person who started"],
      [{ t: "session_task", session, taskId: null }, "only the person who started"],
      [{ t: "create", workspaceId: w, repo: root }, "only an admin"],
      [{ t: "create", repoIds: [repoId] }, "choose a workspace"],
      [{ t: "create", workspaceId: w, options: { mode: "bypassPermissions" } }, "only an admin"],
      [{ t: "task_create", title: "x", repoIds: [repoId] }, "choose a workspace"],
      [{ t: "delivery_merge", session, mount: "api", message: "m" }, "only an admin"],
    ];
    for (const [m, why] of refused) await expect(member.ask(m)).rejects.toThrow(why);
    expect(app.sessions.get(session)!.state).toBe("working");
    // what someone else queued is neither sent ahead, which interrupts the turn, nor removed
    const target = app.sessions.get(session)!;
    await admin.ask({ t: "prompt", session, text: "later" });
    await waitFor(() => target.queued.length === 1);
    const id = target.queued[0]!.id;
    for (const t of ["prompt_now", "prompt_cancel"]) await expect(member.ask({ t, session, id })).rejects.toThrow("only the author");
    expect(target.state).toBe("working");
    await admin.ask({ t: "prompt_cancel", session, id });
    expect(app.sessions.size).toBe(1);
  });

  test("changes her own name and email, never her role, nor anything of someone else's", async () => {
    await member.ask({ t: "user_update", id: "ana", name: "Ana D", email: "ana@example.test" });
    expect(app.store.users.getUser("ana")).toMatchObject({ name: "Ana D", email: "ana@example.test", role: "member" });
    expect(member.got.findLast((m) => m.t === "me")).toMatchObject({ user: { name: "Ana D" } });
    await expect(member.ask({ t: "user_update", id: "ana", role: "admin" })).rejects.toThrow("only an admin");
    await expect(member.ask({ t: "user_update", id: "ana", name: "Boss", role: "admin" })).rejects.toThrow("only an admin");
    await expect(member.ask({ t: "user_update", id: "ana", name: admin.user.name })).rejects.toThrow("already taken");
    await expect(member.ask({ t: "user_update", id: admin.user.id, name: "x" })).rejects.toThrow("only an admin");
    expect(app.store.users.getUser("ana")).toMatchObject({ name: "Ana D", role: "member" });
    await member.ask({ t: "user_update", id: "ana", name: "Ana", email: null });
  });

  test("cannot read the account the machine's agents are signed in with", async () => {
    await expect(member.ask({ t: "account_hint", id: "h1" })).rejects.toThrow("only an admin");
    expect(member.got.some((m) => m.t === "account_hint")).toBe(false);
  });

  test("cannot reach the machine's Android devices", async () => {
    await expect(member.ask({ t: "ext", ext: "android", type: "scan" })).rejects.toThrow("only an admin");
  });
});

describe("an admin", () => {
  test("cannot change their own role, only their name and email", async () => {
    const { id, name } = admin.user;
    await admin.ask({ t: "user_update", id: "ana", role: "admin" }); // another admin is there: it is not about the last one
    await expect(admin.ask({ t: "user_update", id, role: "member" })).rejects.toThrow("your own role");
    await admin.ask({ t: "user_update", id: "ana", role: "member" });
    await admin.ask({ t: "user_update", id, name: "Owner", email: "owner@example.test" });
    expect(app.store.users.getUser(id)).toMatchObject({ name: "Owner", email: "owner@example.test", role: "admin" });
    await admin.ask({ t: "user_update", id, name, email: null });
  });

  test("is told the name and email of the agent's account, or nothing", async () => {
    const provider = app.extHost.provider("claude-code")!;
    const own = provider.account;
    try {
      provider.account = async () => ({ name: "Zoe", email: "zoe@example.test" });
      await admin.ask({ t: "account_hint", id: "h1" });
      expect(admin.got.at(-1)).toEqual({ t: "account_hint", id: "h1", name: "Zoe", email: "zoe@example.test" });
      provider.account = async () => { throw new Error("unreadable"); };
      await admin.ask({ t: "account_hint", id: "h2" });
      expect(admin.got.at(-1)).toEqual({ t: "account_hint", id: "h2" });
    } finally {
      provider.account = own!;
    }
  });
});

describe("a branch landed from a forge", () => {
  test("obeys the checks of the session that made it, whichever workspace the page shows", async () => {
    const other = app.workspaceFor([], "elsewhere");
    await admin.ask({ t: "check_add", workspaceId: w, name: "tests", command: "true" });
    await admin.ask({ t: "setting_set", key: "checks.requireForMerge", scope: "workspace", workspaceId: w, value: true });
    app.scopes.set(admin.ws, other);
    const handle = app.extHost.handle.bind(app.extHost);
    let check: (() => void) | undefined;
    app.extHost.handle = async (_e, _t, _d, req) => void (check = req.delivery(repoId, app.sessions.get(session)!.mounts[0]!.branch).check);
    await admin.ask({ t: "ext", ext: "github", type: "merge" });
    app.extHost.handle = handle;
    expect(() => check!()).toThrow("checks are not green");
  });
  test("seen from another registered folder of the same git repository, it is still that session's", async () => {
    const twin = path.join(root, "api-next");
    execFileSync("git", ["-C", repo, "worktree", "add", "-q", "-b", "next", twin], { stdio: "ignore" });
    app.store.workspaces.insertRepo({ id: "twin", name: "api-next", path: twin, createdAt: 1 });
    const handle = app.extHost.handle;
    const own = app.sessions.get(session)!;
    app.extHost.handle = async (_e, _t, _d, req) => req.delivery("twin", own.mounts[0]!.branch).record("merge", "#1");
    try {
      await admin.ask({ t: "ext", ext: "github", type: "merge" });
    } finally {
      app.extHost.handle = handle;
    }
    expect(own.events.findLast((e) => e.kind === "delivery")?.data).toMatchObject({ action: "merge", mount: own.mounts[0]!.name, message: "#1" });
  });
});

describe("a mode that stops asking", () => {
  const grants = (id: string) => app.sessions.get(id)!.events.filter((e) => e.kind === "mode_granted").map((e) => e.data);
  const newest = (by: string) => [...app.sessions.values()].filter((x) => x.createdBy === by).sort((a, b) => b.createdAt - a.createdAt)[0]!;

  test("is granted in the name of the admin who chose it, and makes the session unattended only while its owner is an admin", async () => {
    await admin.ask({ t: "create", workspaceId: w, options: { mode: "bypassPermissions" } });
    const mine = newest(admin.user.id);
    await waitFor(() => grants(mine.id).length > 0);
    expect(grants(mine.id)).toEqual([{ mode: "bypassPermissions", by: admin.user.id, via: "create", ownerAdmin: true }]);
    expect(mine.unattended()).toBe(true);
    app.store.users.updateUser(admin.user.id, { role: "member" });
    expect(mine.unattended()).toBe(false); // read at each call: no restart, no new event needed
    app.store.users.updateUser(admin.user.id, { role: "admin" });
    expect(mine.unattended()).toBe(true);
  });

  test("chosen by an admin for a member's session, it is recorded but leaves that session attended", async () => {
    await member.ask({ t: "create", workspaceId: w });
    const theirs = newest("ana");
    await waitFor(() => theirs.state === "idle");
    await admin.ask({ t: "session_config", session: theirs.id, configId: "mode", value: "bypassPermissions" });
    expect(grants(theirs.id)).toEqual([{ mode: "bypassPermissions", by: admin.user.id, via: "config", ownerAdmin: false }]);
    expect(theirs.unattended()).toBe(false);
  });

  test("set as the workspace's default by an admin, it is granted in the name of that setting, for admins' sessions only", async () => {
    await admin.ask({ t: "setting_set", key: "sessions.defaultMode", scope: "workspace", workspaceId: w, value: "bypassPermissions" });
    try {
      await admin.ask({ t: "create", workspaceId: w });
      const mine = newest(admin.user.id);
      await waitFor(() => grants(mine.id).length > 0);
      expect(grants(mine.id)).toEqual([{ mode: "bypassPermissions", by: "setting:workspace", via: "default", ownerAdmin: true }]);
      expect(mine.unattended()).toBe(true);
      await member.ask({ t: "create", workspaceId: w });
      const theirs = newest("ana");
      await waitFor(() => grants(theirs.id).length > 0);
      expect(theirs.unattended()).toBe(false);
    } finally {
      await admin.ask({ t: "setting_set", key: "sessions.defaultMode", scope: "workspace", workspaceId: w, value: null });
    }
  });
});

describe("starting and closing sessions for the tools agents will use", () => {
  const plan = (o: Partial<StartPlan> = {}): StartPlan => ({ repos: [app.repoById(repoId)], workspace: app.workspaceById(w), racers: [{ agent: "claude-code" }], isRace: false, options: {}, prompt: "hello", ...o });
  const listed = (id: string) => admin.got.some((m) => m.t === "sessions" && m.list.some((x) => x.id === id));

  test("startPlanned makes a sub-session: parent and key recorded, pages told and onStarted run before its first prompt, its mode nobody's grant", async () => {
    const parent = [...app.sessions.values()].find((x) => x.createdBy === admin.user.id && x.state !== "closed")!;
    let seen: { listed: boolean; prompted: boolean } | undefined;
    const [child] = await app.startPlanned(plan({ options: { mode: "bypassPermissions" } }), admin.user, {
      fail: (e) => { throw e; },
      parentId: parent.id,
      spawnKey: "k1",
      promptBy: `agent:${parent.id}`,
      onStarted: (started) => void (seen = { listed: listed(started[0]!.id), prompted: started[0]!.events.some((e) => e.kind === "user_prompt") }),
    });
    expect(seen).toEqual({ listed: true, prompted: false });
    expect(child!.summary().parentId).toBe(parent.id);
    expect(child!.events.find((e) => e.kind === "spawned")!.data).toEqual({ parent: parent.id, by: `agent:${parent.id}`, onBehalfOf: admin.user.id, key: "k1" });
    expect(app.store.sessions.listSessions().find((r) => r.id === child!.id)!.parent_id).toBe(parent.id);
    await waitFor(() => child!.events.some((e) => e.kind === "user_prompt"));
    expect(child!.events.find((e) => e.kind === "user_prompt")!.data).toMatchObject({ text: "hello", by: `agent:${parent.id}` });
    expect(child!.permissionMode).toBe("bypassPermissions");
    expect(child!.events.some((e) => e.kind === "mode_granted")).toBe(false);
    expect(child!.unattended()).toBe(false);
  });

  test("startPlanned leaves nothing behind when a session cannot be made: no task, no session, and the pages told", async () => {
    const before = app.sessions.size;
    const told = admin.got.length;
    await expect(app.startPlanned(plan({ repos: [{ id: "bad", name: "bad", path: path.join(root, "missing"), createdAt: 1 }], recipeTaskTitle: "Throwaway task" }), admin.user, { fail: () => {} })).rejects.toThrow();
    expect(app.sessions.size).toBe(before);
    expect(app.store.tasks.listTasks().some((t) => t.title === "Throwaway task")).toBe(false);
    expect(admin.got.slice(told).some((m) => m.t === "sessions")).toBe(true);
  });

  test("closeSession archives a parent, but removes it only once its sub-sessions are gone; removing forgets and tells the pages", async () => {
    const child = [...app.sessions.values()].find((x) => x.parentId)! as Session;
    const parent = app.sessions.get(child.parentId!)!;
    await expect(app.closeSession(parent, true)).rejects.toThrow("1 sub-session(s)");
    await expect(admin.ask({ t: "close", session: parent.id, remove: true })).rejects.toThrow("sub-session");
    expect(app.sessions.has(parent.id)).toBe(true);
    await app.closeSession(child, false); // archived: it still holds its row, so the parent still cannot go
    expect(child.state).toBe("closed");
    await expect(app.closeSession(parent, true)).rejects.toThrow("sub-session");
    const told = admin.got.length;
    await app.closeSession(child, true);
    expect(app.sessions.has(child.id)).toBe(false);
    const last = admin.got.slice(told).findLast((m) => m.t === "sessions");
    expect(last && last.t === "sessions" && last.list.some((x) => x.id === child.id)).toBe(false);
    await app.closeSession(parent, true);
    expect(app.sessions.has(parent.id)).toBe(false);
  });
});

describe("a member and the tools agents use", () => {
  test("her session asking for an unattended child is held, and nobody but her or an admin decides it", async () => {
    await member.ask({ t: "create", workspaceId: w });
    const hers = [...app.sessions.values()].filter((x) => x.createdBy === "ana" && x.state !== "closed").sort((a, b) => b.createdAt - a.createdAt)[0]!;
    await waitFor(() => hers.state === "idle" || hers.state === "working");
    expect(await app.coordinator.call(hers.id, "session_create", { key: "u", prompt: "x", mode: "bypassPermissions" })).toContain("Waiting for the human");
    const h = app.store.coordination.listHandoffs().find((x) => x.from === hers.id && x.status === "pending")!;
    expect(h.summary).toContain("mode default"); // never freer than the session asking, which asks
    app.store.users.insertUser({ id: "bo", name: "Bo", role: "member", token: "t-bo" });
    const bo = new Page(app.store.users.getUser("bo")!);
    await expect(bo.ask({ t: "handoff_decide", id: h.id, decision: "approve" })).rejects.toThrow("the person the asking session works for");
    await expect(bo.ask({ t: "handoff_decide", id: h.id, decision: "reject" })).rejects.toThrow("the person the asking session works for");
    expect(app.store.coordination.getHandoff(h.id)!.status).toBe("pending");
    await member.ask({ t: "handoff_decide", id: h.id, decision: "reject", reason: "not now" });
    expect(app.store.coordination.getHandoff(h.id)!.status).toBe("rejected");
  });
  const plan = (o: Partial<StartPlan> = {}): StartPlan => ({ repos: [app.repoById(repoId)], workspace: app.workspaceById(w), racers: [{ agent: "claude-code" }], isRace: false, options: {}, prompt: "hello", ...o });
  const pending = (from: Session) => app.store.coordination.listHandoffs().filter((x) => x.from === from.id && x.status === "pending");
  async function hersWithChild(childOwner: UserInfo, key: string): Promise<{ hers: Session; c: Session }> {
    const known = new Set(app.sessions.keys());
    await member.ask({ t: "create", workspaceId: w });
    const hers = [...app.sessions.values()].find((x) => !known.has(x.id))!;
    await waitFor(() => hers.state === "idle");
    const [c] = await app.startPlanned(plan(), childOwner, { fail: () => {}, parentId: hers.id, spawnKey: key, promptBy: `agent:${hers.id}` });
    await waitFor(() => c!.state === "working"); // turns stay open here
    return { hers, c: c! };
  }

  test("she cannot approve a merge her session asks for: merging is an admin's", async () => {
    const { hers, c } = await hersWithChild(member.user, "m1");
    expect(await app.coordinator.call(hers.id, "session_deliver", { id: c.id, mount: c.mounts[0]!.name, step: "merge", message: "m" })).toContain("Waiting for the human");
    const h = pending(hers).at(-1)!;
    await expect(member.ask({ t: "handoff_decide", id: h.id, decision: "approve" })).rejects.toThrow("only an admin can approve a merge");
    expect(app.store.coordination.getHandoff(h.id)!.status).toBe("pending");
    await member.ask({ t: "handoff_decide", id: h.id, decision: "reject" });
  });

  test("she cannot approve closing a sub-session that is an admin's", async () => {
    const { hers, c } = await hersWithChild(admin.user, "m2");
    expect(await app.coordinator.call(hers.id, "session_close", { id: c.id })).toContain("Waiting for the human");
    const h = pending(hers).at(-1)!;
    await expect(member.ask({ t: "handoff_decide", id: h.id, decision: "approve" })).rejects.toThrow("may not act on that session");
    expect(app.store.coordination.getHandoff(h.id)!.status).toBe("pending");
    expect(c.state).not.toBe("closed");
    await admin.ask({ t: "handoff_decide", id: h.id, decision: "approve" });
    await waitFor(() => app.store.coordination.getHandoff(h.id)!.outcome !== undefined);
    expect(app.store.coordination.getHandoff(h.id)!.outcome).toBe("executed");
    expect(c.state).toBe("closed");
  });

  test("an approved sub-session works for her, not for the admin who approved it", async () => {
    const known = new Set(app.sessions.keys());
    await member.ask({ t: "create", workspaceId: w });
    const hers = [...app.sessions.values()].find((x) => !known.has(x.id))!;
    await waitFor(() => hers.state === "idle");
    await app.coordinator.call(hers.id, "session_create", { key: "own", prompt: "x" });
    const h = pending(hers).at(-1)!;
    await admin.ask({ t: "handoff_decide", id: h.id, decision: "approve" });
    await waitFor(() => app.store.coordination.getHandoff(h.id)!.outcome !== undefined);
    const c = [...app.sessions.values()].find((x) => x.parentId === hers.id)!;
    expect(c.createdBy).toBe("ana");
    expect(hers.events.filter((e) => e.kind === "agent_action").at(-1)!.data).toMatchObject({ action: "create", onBehalfOf: "ana", approvedBy: admin.user.id });
  });

  test("her session never acts alone, even in a mode an admin granted it", async () => {
    const known = new Set(app.sessions.keys());
    await member.ask({ t: "create", workspaceId: w });
    const hers = [...app.sessions.values()].find((x) => !known.has(x.id))!;
    await waitFor(() => hers.state === "idle");
    await admin.ask({ t: "session_config", session: hers.id, configId: "mode", value: "bypassPermissions" });
    expect(hers.permissionMode).toBe("bypassPermissions");
    expect(hers.unattended()).toBe(false);
    expect(await app.coordinator.call(hers.id, "session_create", { key: "alone?", prompt: "x" })).toContain("Waiting for the human");
  });

  test("pr_status reads any session of her workspace, and none of another", async () => {
    const known = new Set(app.sessions.keys());
    await member.ask({ t: "create", workspaceId: w });
    const hers = [...app.sessions.values()].find((x) => !known.has(x.id))!;
    await waitFor(() => hers.state === "idle");
    const mine = new Set(app.sessions.keys());
    await admin.ask({ t: "create", workspaceId: w });
    const his = [...app.sessions.values()].find((x) => !mine.has(x.id))!;
    await waitFor(() => his.state === "idle");
    // an admin's session of the same workspace: read (it has no pull request, which is what it says)
    await expect(app.coordinator.call(hers.id, "pr_status", { id: his.id, mount: his.mounts[0]!.name })).rejects.toThrow("No pull request is recorded");
    const repo2 = path.join(root, "web");
    mkdirSync(repo2);
    const git = (...a: string[]) => execFileSync("git", ["-C", repo2, "-c", "user.email=t@example.test", "-c", "user.name=t", ...a], { stdio: "ignore" });
    git("init", "-q", "-b", "main");
    writeFileSync(path.join(repo2, "b.txt"), "two\n");
    git("add", ".");
    git("commit", "-qm", "init");
    const w2 = app.workspaceFor([(await app.registerRepo(repo2)).id], "elsewhere");
    expect(w2).not.toBe(w);
    const before = new Set(app.sessions.keys());
    await admin.ask({ t: "create", workspaceId: w2 });
    const far = [...app.sessions.values()].find((x) => !before.has(x.id))!;
    await waitFor(() => far.state === "idle");
    await expect(app.coordinator.call(hers.id, "pr_status", { id: far.id, mount: far.mounts[0]!.name })).rejects.toThrow("Unknown session in your workspace");
  });
});
