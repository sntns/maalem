import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ClientMessage, type CiJob, type CiRun, type UserInfo } from "@maalem/protocol";
import type { CiAccess, PullRequestAccess, PullRequestStatus } from "@maalem/ext-api";
import type { WebSocket } from "ws";
import type { AgentLauncher } from "./agent-link.js";
import { createApp, type App } from "./app.js";
import { CI_SETTLE_MS } from "./ci-follow.js";
import { handlers, type Call } from "./handlers/index.js";
import { PR_POLL_MS } from "./pull-requests.js";
import type { Session } from "./session.js";

// The follow-up of a pull request's CI through the whole daemon: a real store and worktrees, an agent in memory, a made-up forge, and a
// clock moved by hand (the daemon looks at pull requests on a timer).
const root = realpathSync(mkdtempSync(path.join(tmpdir(), "maalem-ci-follow-")));
const repo = path.join(root, "api");
const before = process.env.MAALEM_DATA;
const real = { now: Date.now, setInterval: globalThis.setInterval };
const URL1 = "https://forge.example/o/r/pull/7";
const git = (at: string, ...a: string[]) => execFileSync("git", ["-C", at, "-c", "user.email=t@example.test", "-c", "user.name=t", ...a], { encoding: "utf8" }).trim();
const ticks: (() => void)[] = [];
let ahead = 0;
let app: App;
let s: Session;
let me: UserInfo;
let ask: (raw: object) => Promise<void>;

const modes = { currentModeId: "default", availableModes: ["default", "auto"].map((id) => ({ id, name: id })) };
const launchAgent: AgentLauncher = (o) => ({
  confinement: { mode: "off" },
  link: {
    initialize: async () => ({ protocolVersion: 1, agentCapabilities: {} }) as never,
    newSession: async () => ({ sessionId: "a", modes }) as never,
    resumeSession: async () => ({}) as never,
    loadSession: async () => ({}) as never,
    setMode: async () => undefined,
    setConfigOption: async () => ({}),
    prompt: async () => ({ stopReason: "end_turn" }) as never,
    cancel: async () => undefined,
    quotaStatus: async () => ({ pools: [] }),
    close: () => o.exited(null, "SIGTERM"),
  },
});

const forge = { state: "open" as PullRequestStatus["state"], sha: "aaaaaaa1", check: "failure" as "success" | "failure" | "pending", merged: [] as string[] };
const status = (): PullRequestStatus => ({
  number: 7, url: URL1, state: forge.state, draft: false, head: s.mounts[0]!.branch, base: "main", checks: [{ name: "ci", status: forge.check }],
  mergeable: true, approvals: 0, headSha: forge.sha, mergeState: "clean", files: ["a.txt"], filesComplete: true,
});
const access: PullRequestAccess = {
  mergeMethods: ["merge", "rebase"],
  allowedMethods: async () => ["rebase"],
  numberOf: (u) => (u === URL1 ? 7 : undefined),
  status: async () => (asked++, status()),
  merge: async (_dir, _n, method, sha) => { forge.merged.push(`${method} ${sha}`); forge.state = "merged"; },
};
const job: CiJob = { id: "1", name: "ci", state: "failed", log: true, steps: [{ name: "Test", state: "failed" }], notes: [{ message: "1 test failed" }] };
const ci: CiAccess = {
  place: async () => "forge.example/o/r",
  repo: async () => ({ name: "o/r", runs: [] }),
  run: async (): Promise<CiRun> => ({ branch: "b", number: 7, title: "t", url: URL1, sha: forge.sha, at: 1, state: "failed", jobs: [job] }),
  log: async () => "expected 1, got 2",
  rerun: async () => undefined,
};

const kinds = (kind: string) => s.events.filter((e) => e.kind === kind).map((e) => e.data as Record<string, unknown>);
const waitFor = async (ok: () => boolean, what: string) => {
  for (let i = 0; !ok(); i++) {
    if (i > 300) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};
let asked = 0;
/** The daemon looks twice, far enough apart to believe what it reads; `then`: what must come of it. */
async function look(then: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 2; i++) {
    ahead += Math.max(PR_POLL_MS, CI_SETTLE_MS) + 1;
    const was = asked;
    for (const t of ticks) t();
    await waitFor(() => asked > was || forge.state === "merged", "the forge to be asked");
    await new Promise((r) => setTimeout(r, 20)); // its answer is read
  }
  await waitFor(() => then() && s.state === "idle", what);
}
const did = () => kinds("ci_followed").map((d) => d.did);
const questions = () => app.store.coordination.pendingHandoffs();

beforeAll(async () => {
  process.env.MAALEM_DATA = path.join(root, "data");
  Date.now = () => real.now() + ahead;
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(path.join(repo, "a.txt"), "one\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
  git(root, "init", "-q", "--bare", "origin.git");
  git(repo, "remote", "add", "origin", path.join(root, "origin.git"));
  globalThis.setInterval = ((fn: () => void, ms: number) => { if (ms === 15_000) ticks.push(fn); return real.setInterval(() => {}, 1e9); }) as typeof setInterval;
  app = await createApp({ port: 1, defaultRepo: "", launchAgent });
  globalThis.setInterval = real.setInterval;
  app.extHost.pullRequest = (url) => (url === URL1 ? { extension: "fake", number: 7, access } : undefined);
  app.extHost.ci = () => [ci];
  me = app.store.users.listUsers().find((u) => u.role === "admin")!;
  const ws = { OPEN: 1, readyState: 1, send: () => {}, close: () => {} } as unknown as WebSocket;
  ask = async (raw) => {
    const m = ClientMessage.parse(raw);
    await (handlers[m.t] as (m: unknown, c: Call) => unknown)(m, { app, ws, me, s, fail: (e) => { throw e; }, reply: () => {} });
  };
  const w = app.workspaceFor([(await app.registerRepo(repo)).id], "work");
  await ask({ t: "create", workspaceId: w });
  s = [...app.sessions.values()][0]!;
  await waitFor(() => s.state === "idle", "the session");
  git(s.mounts[0]!.dir, "push", "-q", "origin", `HEAD:${s.mounts[0]!.branch}`);
  await ask({ t: "prompt", session: s.id, text: "open it" });
  await waitFor(() => kinds("turn_end").length === 1 && s.state === "idle", "its first turn");
  s.note("pull_request", { url: URL1 });
});
afterAll(async () => {
  Date.now = real.now;
  globalThis.setInterval = real.setInterval;
  for (const x of app.sessions.values()) await x.close(false).catch(() => {});
  app.store.close();
  if (before === undefined) delete process.env.MAALEM_DATA;
  else process.env.MAALEM_DATA = before;
  rmSync(root, { recursive: true, force: true });
});

test("with no page open: a failure goes to the agent with its log, the third one waits for the person, and a pass is asked then merged", async () => {
  expect(ticks.length).toBeGreaterThan(0);
  await look(() => did().length === 1, "the failure to be told");
  expect(kinds("ci_followed")).toMatchObject([{ did: "told", verdict: "failed", sha: "aaaaaaa1" }]);
  const told = kinds("user_prompt").at(-1)!;
  expect(told.by).toBeUndefined();
  expect(told.text).toContain("ci > Test\n1 test failed\n\nexpected 1, got 2");
  for (const sha of ["bbbbbbb2", "ccccccc3"]) {
    forge.sha = sha;
    const n = did().length;
    await look(() => did().length === n + 1, "the next failure");
  }
  expect(did()).toEqual(["told", "told", "stopped"]);
  expect(app.listSessions()[0]!.pullRequests).toMatchObject([{ number: 7, ci: "failed", stopped: "ci" }]);

  forge.sha = "ddddddd4";
  forge.check = "success";
  await look(() => did().length === 4, "the question");
  const h = questions();
  expect(h).toHaveLength(1); // the session asks before it acts
  expect(app.listSessions()[0]!.pullRequests![0]!.stopped).toBeUndefined();
  forge.sha = "eeeeeee5"; // pushed again: the question is about another commit
  await look(() => did().length === 5, "the next question");
  const now = questions();
  expect(now.map((x) => x.id)).not.toEqual(h.map((x) => x.id));
  expect(now).toHaveLength(1);
  const prompts = kinds("user_prompt").length;
  await ask({ t: "handoff_decide", id: now[0]!.id, decision: "approve" });
  await waitFor(() => forge.merged.length > 0, "the merge");
  expect(forge.merged).toEqual(["rebase eeeeeee5"]);
  await look(() => app.listSessions()[0]!.pullRequests![0]!.state === "merged", "the page to know");
  expect([kinds("user_prompt").length, questions().length]).toEqual([prompts, 0]);
});
