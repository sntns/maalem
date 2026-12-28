// Two sessions of a workspace, neither on a task, with the real agent (a little quota): A lists its peers and writes to B.
// Without a link the message waits for the human; with a link and the workspace setting it is delivered directly.
// usage: bun scripts/peers-e2e.ts
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Wire } from "./lib/wire.js";
import { log, check, finish, startDaemon } from "./lib/e2e.js";

const PORT = 4397;
const root = mkdtempSync(path.join(os.tmpdir(), "maalem-peers-"));
const dataDir = path.join(root, "data");
const repo = path.join(root, "repo");
const git = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { stdio: "ignore" });
execFileSync("git", ["init", "-q", "-b", "main", repo]);
writeFileSync(path.join(repo, "README.md"), "# scratch\n");
git("add", "-A");
git("commit", "-qm", "init");

const daemon = await startDaemon({ port: PORT, dataDir });

const wire = new Wire({ port: PORT, token: readFileSync(path.join(dataDir, "owner.token"), "utf8").trim() });
const ws = wire.ws;
const events = wire.events;
let sessions = wire.sessions, workspaces = wire.workspaces, links = wire.links, handoffs = wire.handoffs;

const errors: string[] = [];
wire.onMessage = (m) => {
  sessions = wire.sessions; workspaces = wire.workspaces; links = wire.links; handoffs = wire.handoffs;
  if (m.t === "error") (errors.push(m.message), log("daemon error:", m.message));
};
const send = (o: unknown) => ws.send(JSON.stringify(o));
const waitFor = async (what: string, pred: () => boolean, ms = 120_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timeout waiting for: ${what}`);
};

try {
  await new Promise((r) => ws.once("open", r));
  send({ t: "hello", cursors: {} });
  send({ t: "workspace_create", name: "demo" });
  await waitFor("workspace", () => workspaces.length === 1);
  const w = workspaces[0];
  send({ t: "workspace_add_repo", id: w.id, path: repo });
  await waitFor("repo in workspace", () => workspaces[0].repoIds?.length === 1);
  send({ t: "hello", workspaceId: w.id, cursors: {} });
  send({ t: "create", workspaceId: w.id });
  await waitFor("session B", () => sessions.length === 1);
  send({ t: "create", workspaceId: w.id });
  await waitFor("session A", () => sessions.length === 2);
  const [b, a] = sessions;
  await waitFor("both idle", () => sessions.every((s) => s.state === "idle"));
  check(!a.taskId && !b.taskId, "neither session is on a task");

  log("== phase 1: A lists its peers and writes to B (no link: the human decides)");
  const askA = (text: string) => send({ t: "prompt", session: a.id, text });
  askA(`Call your "peers" tool, then call "send_message" to the session with id ${b.id} with the text PING-7. Then reply with only DONE.`);
  await waitFor("a pending message", () => handoffs.some((h) => h.status === "pending" && h.kind === "message"), 90_000);
  const h1 = handoffs.find((h) => h.status === "pending")!;
  check(h1.from === a.id && h1.to === b.id && !h1.taskId, "the message is from A to B and has no task", JSON.stringify({ taskId: h1.taskId }));
  check(h1.text.includes("PING-7"), "it carries the text");
  check(!(events[b.id] ?? []).some((e) => e.kind === "user_prompt"), "B received nothing before approval");
  send({ t: "handoff_decide", id: h1.id, decision: "approve" });
  await waitFor("B got it", () => (events[b.id] ?? []).some((e) => e.kind === "user_prompt" && /PING-7/.test(e.data.text)), 60_000);
  check(true, "after approval B received the message");
  await waitFor("A done", () => (events[a.id] ?? []).filter((e) => e.kind === "turn_end").length === 1, 90_000);
  await waitFor("B done", () => (events[b.id] ?? []).filter((e) => e.kind === "turn_end").length === 1, 90_000);

  log("== phase 2: linked + workspace setting: delivered directly");
  send({ t: "setting_set", scope: "workspace", workspaceId: w.id, key: "coordination.delivery", value: "linked" });
  send({ t: "link_add", workspaceId: w.id, from: { kind: "maalem", id: a.id }, to: { kind: "maalem", id: b.id }, kind: "related" });
  await waitFor("link", () => links.length === 1);
  const before = handoffs.length;
  askA(`Call your "send_message" tool to the session with id ${b.id} with the text PING-8. Then reply with only DONE.`);
  await waitFor("B got the direct one", () => (events[b.id] ?? []).some((e) => e.kind === "user_prompt" && /PING-8/.test(e.data.text)), 90_000);
  check(true, "B received PING-8 with no approval");
  check(handoffs.length === before, "no proposal was created for it");
  check((events[a.id] ?? []).some((e) => e.kind === "message_sent") && (events[b.id] ?? []).some((e) => e.kind === "message_received"), "both sessions keep a trace of it");

  log("== phase 3: automatic delivery, the thread's trace and the prompt's origin");
  const idle = (id: string) => sessions.find((s) => s.id === id)?.state === "idle";
  await waitFor("both idle", () => idle(a.id) && idle(b.id), 180_000);
  send({ t: "setting_set", scope: "workspace", workspaceId: w.id, key: "coordination.delivery", value: "auto" });
  send({ t: "link_delete", id: links[0]!.id });
  await waitFor("unlinked", () => links.length === 0);
  const handoffsBefore = handoffs.length;
  askA(`Call your "send_message" tool to the session with id ${b.id} with the text PING-9. Then reply with only DONE.`);
  await waitFor("B got the automatic one", () => (events[b.id] ?? []).some((e) => e.kind === "user_prompt" && /PING-9/.test(e.data.text)), 90_000);
  check(handoffs.length === handoffsBefore, "delivered with no proposal, though the sessions are not linked");
  const sent = (events[a.id] ?? []).filter((e) => e.kind === "message_sent").at(-1)?.data;
  const got = (events[b.id] ?? []).find((e) => e.kind === "user_prompt" && /PING-9/.test(e.data.text))?.data;
  check(!!sent?.id && sent.text.includes("PING-9") && sent.hop === 1 && !sent.held, "A's log names the message, its text and hop 1", JSON.stringify(sent));
  check(got?.origin?.kind === "peer" && got.origin.messages?.[0]?.id === sent?.id && !got.by, "B's prompt says it came from A's message, not from a person", JSON.stringify(got?.origin));
  check(/^\[Maalem\] Message from another session/.test(got?.text ?? ""), "B's agent reads it after Maalem's own header");
} catch (err) {
  check(false, err instanceof Error ? err.message : String(err));
} finally {
  ws.close();
  daemon.kill("SIGINT");
  await new Promise((r) => (daemon.exitCode !== null ? r(null) : daemon.once("exit", r)));
  // the agent left transcripts for the scratch worktrees in Claude's folder: they are ours, remove them
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
  const tag = root.replace(/[^A-Za-z0-9]/g, "-");
  for (const d of readdirSync(projects)) if (d.includes(tag) || d.includes(path.basename(root).replace(/[^A-Za-z0-9]/g, "-"))) rmSync(path.join(projects, d), { recursive: true });
  rmSync(root, { recursive: true });
}
finish();
