import { afterAll, beforeAll, expect, test } from "bun:test";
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

// What a session has left to land, as the pages hear of it through the whole daemon: two sessions on one repository, an agent in memory.
const root = realpathSync(mkdtempSync(path.join(tmpdir(), "maalem-changes-")));
const repo = path.join(root, "api");
const before = process.env.MAALEM_DATA;
const git = (at: string, ...a: string[]) => execFileSync("git", ["-C", at, "-c", "user.email=t@example.test", "-c", "user.name=t", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const got: ServerMessage[] = [];
let app: App;
let during: (client: ClientSide) => void = () => {}; // what the agent does in its turn
let me: UserInfo;
const ws = { OPEN: 1, readyState: 1, send: (s: string) => void got.push(JSON.parse(s) as ServerMessage), close: () => {} } as unknown as WebSocket;

const launchAgent: AgentLauncher = (o) => ({
  confinement: { mode: "off" },
  link: {
    initialize: async () => ({ protocolVersion: 1, agentCapabilities: {} }) as never,
    newSession: async () => ({ sessionId: "a" }) as never,
    resumeSession: async () => ({}) as never,
    loadSession: async () => ({}) as never,
    setMode: async () => undefined,
    setConfigOption: async () => ({}),
    prompt: async () => (during(o.client), { stopReason: "end_turn" }) as never,
    cancel: async () => undefined,
    quotaStatus: async () => ({ pools: [] }),
    close: () => o.exited(null, "SIGTERM"),
  },
});
const ask = async (raw: object) => {
  const m = ClientMessage.parse(raw);
  const s = "session" in m && m.session !== undefined ? app.sessions.get(m.session) : undefined;
  await (handlers[m.t] as (m: unknown, c: Call) => unknown)(m, { app, ws, me, s: s!, fail: (e) => { throw e; }, reply: (x) => app.send(ws, x) });
};
const waitFor = async (ok: () => boolean, what: string) => {
  for (let i = 0; !ok(); i++) {
    if (i > 500) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};
/** The last changes the page got for a session. */
const changes = (s: Session) => got.flatMap((m) => (m.t === "diff" && m.session === s.id ? [m.parts.map((p) => p.diff).join("")] : [])).at(-1);

beforeAll(async () => {
  process.env.MAALEM_DATA = path.join(root, "data");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(path.join(repo, "a.txt"), "one\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
  app = await createApp({ port: 1, defaultRepo: "", launchAgent });
  me = app.store.users.listUsers().find((u) => u.role === "admin")!;
  app.clients.add(ws);
  app.who.set(ws, me);
  const w = app.workspaceFor([(await app.registerRepo(repo)).id], "work");
  await ask({ t: "create", workspaceId: w });
  await ask({ t: "create", workspaceId: w });
  await waitFor(() => [...app.sessions.values()].filter((s) => s.state === "idle").length === 2, "two sessions");
});
afterAll(async () => {
  for (const s of app.sessions.values()) await s.close(false).catch(() => {});
  app.store.close();
  if (before === undefined) delete process.env.MAALEM_DATA;
  else process.env.MAALEM_DATA = before;
  rmSync(root, { recursive: true, force: true });
});

test("a session's counter falls when another session lands its branch", async () => {
  const [one, two] = [...app.sessions.values()] as [Session, Session];
  const dir = one.mounts[0]!.dir;
  writeFileSync(path.join(dir, "a.txt"), "two\n");
  git(dir, "commit", "-qam", "work");
  await ask({ t: "diff", session: one.id });
  expect(changes(one)).toContain("+two");
  // the other session's agent merges it in a shell: nothing is written in the first one's folder
  git(repo, "merge", "-q", "--no-ff", "-m", "merge", one.mounts[0]!.branch);
  await ask({ t: "prompt", session: two.id, text: "merge it" });
  await waitFor(() => changes(one) === "", "the first session to be told");
});

test("what an agent writes in a folder of its own making is told on its session, until it lands", async () => {
  const s = [...app.sessions.values()][1]!;
  const side = path.join(root, "side");
  const outside = () => got.flatMap((m) => (m.t === "diff" && m.session === s.id ? [m.outside?.map((w) => `${w.name} ${w.branch} ${w.files}`).join() ?? ""] : [])).at(-1);
  during = (client) => {
    git(repo, "worktree", "add", "-q", "-b", "feat/side", side);
    writeFileSync(path.join(side, "side.txt"), "x\n");
    client.update({ sessionId: "a", update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "Terminal", kind: "execute", status: "pending", rawInput: { command: `git worktree add ${side} && echo x > ${side}/side.txt` } } });
  };
  await ask({ t: "prompt", session: s.id, text: "work" });
  await waitFor(() => outside() === "side feat/side 1", "the folder to be told");
  during = () => {
    git(side, "add", "-A");
    git(side, "commit", "-qm", "side");
    git(repo, "merge", "-q", "--no-ff", "-m", "merge", "feat/side");
  };
  await ask({ t: "prompt", session: s.id, text: "merge it" });
  await waitFor(() => outside() === "", "the folder to be left out");
  expect(s.events.filter((e) => e.kind === "outside_work")).toHaveLength(1);
});
