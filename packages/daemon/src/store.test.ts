import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MIGRATIONS, type MountRow, type SessionRow, Store } from "./store.js";

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "maalem-store-"));
const session = (id: string, workspace?: string): SessionRow => ({
  id, repo_root: "/r", worktree_dir: `/wt/${id}`, branch: `b-${id}`, base: "base", title: "", state: "idle", acp_session_id: null, mode: null,
  created_at: 1, updated_at: 1, cwd: `/wt/${id}`, task_id: null, ...(workspace ? { workspace_id: workspace } : {}),
});
const mount = (repo: string): MountRow => ({ name: "m", repo_id: repo, worktree_dir: "/wt", branch: "b", base: "base" });
const rule = (id: string, workspaceId: string) => ({ id, workspaceId, tool: "read" as const, scope: "worktree" as const, action: "allow" as const, createdAt: 1 });

function fresh() {
  const store = new Store(tmp());
  store.workspaces.insertRepo({ id: "r1", name: "r", path: "/r", createdAt: 1 });
  store.workspaces.insertWorkspace({ id: "w1", name: "one", createdAt: 1 });
  return store;
}

describe("session creation is all or nothing", () => {
  test("a mount that cannot be stored leaves no session row", () => {
    const store = fresh();
    expect(() => store.sessions.createSession(session("s1", "w1"), [mount("r1"), mount("unknown-repo")])).toThrow();
    expect(store.sessions.listSessions()).toEqual([]);
    store.sessions.createSession(session("s2", "w1"), [mount("r1")]);
    expect(store.sessions.listSessions().map((s) => s.id)).toEqual(["s2"]);
    expect(store.sessions.listMounts("s2")).toHaveLength(1);
    store.close();
  });
});

describe("workspace integrity", () => {
  test("a session or task cannot point at a workspace that does not exist", () => {
    const store = fresh();
    expect(() => store.sessions.createSession(session("s1", "nope"), [mount("r1")])).toThrow(/unknown workspace/);
    expect(() => store.tasks.insertTask({ id: "t1", title: "t", description: "", status: "open", repoIds: [], createdAt: 1, workspaceId: "nope" })).toThrow(/unknown workspace/);
    store.close();
  });

  test("a workspace with sessions or tasks cannot be deleted, and nothing is half-deleted", () => {
    const store = fresh();
    store.governance.addRule(rule("x", "w1"));
    store.sessions.createSession(session("s1", "w1"), [mount("r1")]);
    expect(() => store.workspaces.deleteWorkspace("w1")).toThrow(/still has sessions or tasks/);
    expect(store.governance.listRules()).toHaveLength(1);
    expect(store.workspaces.listWorkspaces()).toHaveLength(1);
    store.close();
  });

  test("deleting an empty workspace takes its rules, checks and settings with it", () => {
    const store = fresh();
    store.governance.addRule(rule("x", "w1"));
    store.governance.addCheck({ id: "c", workspaceId: "w1", name: "t", command: "true", createdAt: 1 });
    store.settings.setSetting("workspace", "w1", "checks.requireForMerge", true);
    store.workspaces.deleteWorkspace("w1");
    expect(store.governance.listRules()).toEqual([]);
    expect(store.governance.listChecks()).toEqual([]);
    expect(store.settings.settingsOf("workspace", "w1")).toEqual({});
    expect(() => store.governance.addRule(rule("y", "w1"))).toThrow();
    store.close();
  });
});

describe("migration v17", () => {
  test("rows of a workspace that no longer exists are dropped, the others survive", () => {
    const dir = tmp();
    const old = new Database(path.join(dir, "maalem.db"), { create: true });
    old.exec("PRAGMA foreign_keys = ON;");
    for (let v = 0; v < 16; v++) {
      const m = MIGRATIONS[v]!;
      if (typeof m === "string") old.exec(m);
      else m(old);
    }
    old.exec("PRAGMA user_version = 16");
    old.query("INSERT INTO workspaces (id, name, created_at) VALUES ('w1', 'one', 1)").run();
    const addRule = (id: string, w: string) => old.query("INSERT INTO approval_rules (id, workspace_id, tool, scope, action, created_at) VALUES (?, ?, 'read', 'worktree', 'allow', 1)").run(id, w);
    addRule("kept", "w1");
    addRule("orphan", "gone");
    old.close();
    const store = new Store(dir);
    expect(store.governance.listRules().map((r) => r.id)).toEqual(["kept"]);
    expect(() => store.governance.addRule(rule("z", "gone"))).toThrow();
    store.close();
  });
});

describe("when the turn-by-turn review began", () => {
  test("is recorded once, when the data first gets this version, and kept across restarts", () => {
    const dir = tmp();
    const before = Date.now();
    const first = new Store(dir);
    const at = first.settings.turnsSeenFrom();
    first.close();
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
    const again = new Store(dir);
    expect(again.settings.turnsSeenFrom()).toBe(at);
    again.close();
  });
});

describe("migration v19", () => {
  test("data from before gets its copy kept and the time the turn-by-turn review began", () => {
    const dir = tmp();
    const old = new Database(path.join(dir, "maalem.db"), { create: true });
    old.exec("PRAGMA foreign_keys = ON;");
    for (let v = 0; v < 18; v++) {
      const m = MIGRATIONS[v]!;
      if (typeof m === "string") old.exec(m);
      else m(old);
    }
    old.exec("PRAGMA user_version = 18");
    old.close();
    const before = Date.now();
    const store = new Store(dir);
    expect(existsSync(path.join(dir, "maalem.db.before-v18"))).toBe(true);
    expect(store.settings.turnsSeenFrom()).toBeGreaterThanOrEqual(before);
    store.close();
  });
});

describe("migration v21", () => {
  test("the old linked-direct switch becomes the delivery setting, at each layer; the inbox keeps a message's id and hop", () => {
    const dir = tmp();
    const old = new Database(path.join(dir, "maalem.db"), { create: true });
    old.exec("PRAGMA foreign_keys = ON;");
    for (let v = 0; v < 20; v++) {
      const m = MIGRATIONS[v]!;
      if (typeof m === "string") old.exec(m);
      else m(old);
    }
    old.exec("PRAGMA user_version = 20");
    const put = old.query("INSERT INTO settings (scope, owner, key, value) VALUES (?, ?, ?, ?)");
    put.run("application", "", "coordination.linkedDirect", "true");
    put.run("workspace", "w1", "coordination.linkedDirect", "false"); // overrode the application's true: must stay strict
    put.run("workspace", "w2", "coordination.linkedDirect", "true");
    old.close();
    const store = new Store(dir);
    expect(existsSync(path.join(dir, "maalem.db.before-v20"))).toBe(true);
    expect(store.settings.settingsOf("application", "")).toEqual({ "coordination.delivery": "linked" });
    expect(store.settings.settingsOf("workspace", "w1")).toEqual({ "coordination.delivery": "approve" });
    expect(store.settings.settingsOf("workspace", "w2")).toEqual({ "coordination.delivery": "linked" });
    store.sessions.insertSession({ id: "s", repo_root: "/x", worktree_dir: "/w", branch: "b", base: "a", title: "S", state: "idle", acp_session_id: null, mode: null, created_at: 1, updated_at: 1, cwd: null, task_id: null });
    store.coordination.addInbox("i1", "s", "hello", "a", { messageId: "m1", hop: 2 });
    store.coordination.addInbox("i2", "s", "notice", "human");
    expect(store.coordination.pendingInbox("s")).toEqual([
      { id: "i1", text: "hello", source: "a", messageId: "m1", hop: 2 },
      { id: "i2", text: "notice", source: "human" },
    ]);
    store.close();
  });
});

describe("migration v24", () => {
  test("existing sessions keep no parent, a new one keeps its own; proposals are kept and may be agent requests", () => {
    const dir = tmp();
    const old = new Database(path.join(dir, "maalem.db"), { create: true });
    old.exec("PRAGMA foreign_keys = ON;");
    for (let v = 0; v < 23; v++) {
      const m = MIGRATIONS[v]!;
      if (typeof m === "string") old.exec(m);
      else m(old);
    }
    old.exec("PRAGMA user_version = 23");
    old.exec("INSERT INTO sessions (id, repo_root, worktree_dir, branch, base, title, state, created_at, updated_at) VALUES ('old', '/x', '/w', 'b', 'a', 'Old', 'idle', 1, 1)");
    old.exec("INSERT INTO handoffs (id, kind, from_session, from_remote, text, summary, status, created_at, decided_by, workspace_id) VALUES ('h0', 'message', 'old', NULL, 'hi', '', 'approved', 1, 'u1', 'w1'), ('far', 'message', 'old', 'a@laptop', 'hey', 'A · laptop', 'pending', 1, NULL, 'w1')");
    old.close();
    const store = new Store(dir);
    expect(existsSync(path.join(dir, "maalem.db.before-v23"))).toBe(true);
    const row = { repo_root: "/x", worktree_dir: "/w", branch: "b", base: "a", title: "S", state: "idle" as const, acp_session_id: null, mode: null, created_at: 2, updated_at: 2, cwd: null, task_id: null };
    store.sessions.insertSession({ id: "child", ...row, parent_id: "old" });
    const rows = store.sessions.listSessions();
    expect(rows.find((r) => r.id === "old")!.parent_id).toBeNull();
    expect(rows.find((r) => r.id === "child")!.parent_id).toBe("old");
    // the proposals kept everything, and one may now be an agent's request to act on a session
    expect(store.coordination.getHandoff("h0")).toMatchObject({ kind: "message", from: "old", text: "hi", status: "approved", decidedBy: "u1", workspaceId: "w1" });
    expect(store.coordination.getHandoff("far")).toMatchObject({ from: "a@laptop", status: "pending" }); // a sender on another machine is not lost
    store.coordination.insertHandoff({ id: "h1", kind: "action", from: "child", text: "{}", summary: "archive", status: "pending", createdAt: 3 });
    expect(store.coordination.getHandoff("h1")!.kind).toBe("action");
    store.close();
    const db = new Database(path.join(dir, "maalem.db"));
    expect(db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'sessions_by_parent'").get()).toBeTruthy();
    db.close();
  });
});

describe("migration v25", () => {
  test("an agent request keeps what came of it once approved; one approved but never run is marked failed, never run again", () => {
    const store = new Store(tmp());
    const row = { repo_root: "/x", worktree_dir: "/w", branch: "b", base: "a", title: "S", state: "idle" as const, acp_session_id: null, mode: null, created_at: 1, updated_at: 1, cwd: null, task_id: null };
    store.sessions.insertSession({ id: "p", ...row });
    const h = (id: string, key?: string) => store.coordination.insertHandoff({ id, kind: "action", from: "p", text: "{}", summary: "s", status: "pending", createdAt: 1 }, key);
    h("h1");
    h("h2");
    store.coordination.decideHandoff("h1", "approved", undefined, undefined, "admin");
    store.coordination.decideHandoff("h2", "approved", undefined, undefined, "admin");
    store.coordination.setOutcome("h1", "executed", "started session c1");
    expect(store.coordination.abandonUnfinishedActions("the daemon stopped before it ran")).toEqual(["h2"]);
    expect(store.coordination.getHandoff("h1")).toMatchObject({ status: "approved", outcome: "executed", result: "started session c1" });
    expect(store.coordination.getHandoff("h2")).toMatchObject({ status: "approved", outcome: "failed", result: "the daemon stopped before it ran" });
    expect(store.coordination.abandonUnfinishedActions("again")).toEqual([]);
  });
  test("a caller's key names one pending request at a time: found again, refused twice", () => {
    const store = new Store(tmp());
    const row = { repo_root: "/x", worktree_dir: "/w", branch: "b", base: "a", title: "S", state: "idle" as const, acp_session_id: null, mode: null, created_at: 1, updated_at: 1, cwd: null, task_id: null };
    store.sessions.insertSession({ id: "p", ...row });
    store.sessions.insertSession({ id: "q", ...row });
    const h = (id: string, from: string, key: string) => store.coordination.insertHandoff({ id, kind: "action", from, text: "{}", summary: "s", status: "pending", createdAt: 1 }, key);
    h("h1", "p", "k");
    expect(store.coordination.pendingActionByKey("p", "k")?.id).toBe("h1");
    expect(store.coordination.pendingActionByKey("q", "k")).toBeUndefined();
    expect(() => h("h2", "p", "k")).toThrow();
    h("h3", "q", "k"); // another caller's key is its own
    store.coordination.decideHandoff("h1", "rejected", undefined, "no", "admin");
    expect(store.coordination.pendingActionByKey("p", "k")).toBeUndefined();
    h("h4", "p", "k"); // refused, it may be asked again
  });
});

describe("data numbered on the branch of the sub-sessions (its v22 to v24 were not main's)", () => {
  // 22: the sub-sessions; 23: with the actions' outcomes; 24: with the recipes' triggers; never the senders on other machines
  test.each([22, 23, 24])("version %i gets what it lacks, once, and keeps its rows", (version) => {
    const dir = tmp();
    const old = new Database(path.join(dir, "maalem.db"), { create: true });
    old.exec("PRAGMA foreign_keys = ON;");
    for (const [v, m] of MIGRATIONS.entries()) {
      if (version === 22 && v === 24) break;
      if (typeof m === "string") old.exec(m);
      else m(old);
    }
    old.exec("ALTER TABLE handoffs DROP COLUMN from_remote");
    if (version < 24) old.exec("DROP TABLE recipe_runs; ALTER TABLE recipes DROP COLUMN trigger_json; ALTER TABLE recipes DROP COLUMN trigger_by; ALTER TABLE recipes DROP COLUMN fired_at");
    old.exec(`PRAGMA user_version = ${version}`);
    old.exec("INSERT INTO workspaces (id, name, created_at) VALUES ('w1', 'W', 1)");
    old.exec("INSERT INTO recipes (id, workspace_id, name, created_at) VALUES ('r1', 'w1', 'R', 1)");
    old.exec("INSERT INTO sessions (id, repo_root, worktree_dir, branch, base, title, state, created_at, updated_at, workspace_id, parent_id) VALUES ('p', '/x', '/w', 'b', 'a', 'P', 'idle', 1, 1, 'w1', NULL), ('c', '/x', '/w', 'b', 'a', 'C', 'idle', 1, 1, 'w1', 'p')");
    old.close();
    const store = new Store(dir);
    expect(existsSync(path.join(dir, `maalem.db.before-v${version}`))).toBe(true);
    expect(store.sessions.listSessions().find((r) => r.id === "c")!.parent_id).toBe("p");
    expect(store.governance.listRecipes().map((r) => r.id)).toEqual(["r1"]);
    expect(store.governance.takeRecipeRun("r1", "k", 1)).toBe(true);
    store.coordination.insertHandoff({ id: "h", kind: "action", from: "p", text: "{}", summary: "s", status: "pending", createdAt: 1 }, "key");
    store.coordination.decideHandoff("h", "approved", undefined, undefined, "admin");
    store.coordination.setOutcome("h", "executed", "done");
    expect(store.coordination.getHandoff("h")).toMatchObject({ outcome: "executed" });
    store.coordination.insertHandoff({ id: "far", kind: "message", from: "x@laptop", to: "c", text: "hi", summary: "X · laptop", status: "pending", createdAt: 1 });
    expect(store.coordination.getHandoff("far")!.from).toBe("x@laptop");
    store.close();
    new Store(dir).close(); // and opens again with nothing left to do
  });
});
