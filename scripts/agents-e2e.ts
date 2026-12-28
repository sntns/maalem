// Agents driving sessions, with the real agent (a little quota). A session an admin grants `auto` starts a sub-session alone,
// waits for it and archives it through its tools; a session left in `default` asks, and the request runs once a person approves it.
// No forge merge here (that needs a real pull request): the merge rules are covered by agent-control.test.ts.
// usage: bun scripts/agents-e2e.ts
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Wire } from "./lib/wire.js";
import { check, finish, log, makeRepo, ownerToken, startDaemon, stopDaemon } from "./lib/e2e.js";

const PORT = 4393;
const root = mkdtempSync(path.join(os.tmpdir(), "maalem-agents-"));
const dataDir = path.join(root, "data");
const repo = makeRepo(path.join(root, "repo"));

const daemon = await startDaemon({ port: PORT, dataDir });
const wire = new Wire({ port: PORT, token: ownerToken(dataDir) });
const { ws, events } = wire;
wire.onMessage = (m) => void (m.t === "error" && log("daemon error:", m.message));
const send = (o: unknown) => ws.send(JSON.stringify(o));
const waitFor = async (what: string, pred: () => boolean, ms = 120_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timeout waiting for: ${what}`);
};
const of = (id: string, kind: string) => (events[id] ?? []).filter((e) => e.kind === kind);
const state = (id: string) => wire.session(id)?.state;
const childOf = (id: string) => wire.sessions.find((s) => s.parentId === id);
/** A new session of the workspace, idle. */
async function newSession(w: string): Promise<string> {
  const known = new Set(wire.sessions.map((s) => s.id));
  send({ t: "create", workspaceId: w });
  await waitFor("a new session", () => wire.sessions.some((s) => !known.has(s.id)));
  const id = wire.sessions.find((s) => !known.has(s.id))!.id;
  await waitFor("it is idle", () => state(id) === "idle", 90_000);
  return id;
}
const modesOf = (id: string): string[] => {
  const created = of(id, "session_created").at(-1)?.data as { modes?: { availableModes?: { id: string }[] } } | undefined;
  return created?.modes?.availableModes?.map((m) => m.id) ?? [];
};

try {
  await new Promise((r) => ws.once("open", r));
  send({ t: "hello", cursors: {} });
  send({ t: "workspace_create", name: "agents" });
  await waitFor("workspace", () => wire.workspaces.length === 1);
  const w = wire.workspaces[0]!.id;
  send({ t: "workspace_add_repo", id: w, path: repo });
  await waitFor("repo in workspace", () => wire.workspaces[0]!.repoIds?.length === 1);
  send({ t: "hello", workspaceId: w, cursors: {} });

  log("== phase 1: granted auto by the admin, the agent starts a sub-session alone, waits for it, archives it");
  const a = await newSession(w);
  const modes = modesOf(a);
  const mode = modes.includes("auto") ? "auto" : "bypassPermissions";
  if (mode !== "auto") log(`the agent offers no "auto" mode (${modes.join(", ")}): granting ${mode} instead`);
  send({ t: "session_config", session: a, configId: "mode", value: mode });
  await waitFor("the grant", () => of(a, "mode_granted").length > 0, 30_000);
  check((of(a, "mode_granted").at(-1)!.data as { mode: string }).mode === mode, `the admin's grant of ${mode} is recorded`);
  send({
    t: "prompt", session: a,
    text: 'Call your "session_create" tool with key "e2e-one" and prompt "Reply with only the word OK." Then call "session_status" on the session it started until its state is idle (at most 6 calls), then call "session_close" on it (do not remove it). Then reply with only DONE.',
  });
  await waitFor("a sub-session", () => !!childOf(a), 180_000);
  const c1 = childOf(a)!.id;
  check(!wire.handoffs.some((h) => h.from === a && h.kind === "action"), "it started without asking a person");
  await waitFor("the sub-session's turn", () => of(c1, "turn_end").length > 0, 180_000);
  const spawned = of(c1, "spawned")[0]?.data as { parent?: string; by?: string; onBehalfOf?: string } | undefined;
  check(spawned?.parent === a && spawned.by === `agent:${a}`, "the sub-session records which session started it", JSON.stringify(spawned));
  check((of(c1, "user_prompt")[0]?.data as { by?: string } | undefined)?.by === `agent:${a}`, "its first prompt is the agent's, not a person's");
  await waitFor("archived", () => state(c1) === "closed", 240_000);
  check(true, "the agent archived its sub-session");
  await waitFor("A done", () => of(a, "turn_end").length > 0, 120_000);
  const actions = of(a, "agent_action").map((e) => e.data as { action: string; held?: string; failed?: boolean; approvedBy?: string });
  check(actions.some((x) => x.action === "create" && !x.held && !x.failed && !x.approvedBy), "the creation is audited, alone", JSON.stringify(actions));
  check(actions.some((x) => x.action === "close" && !x.failed), "the archive is audited");

  log("== phase 2: in default mode the request waits; approved, it runs once");
  const b = await newSession(w);
  send({ t: "prompt", session: b, text: 'Call your "session_create" tool with key "e2e-two" and prompt "Reply with only the word OK." Then reply with only DONE.' });
  await waitFor("a held request", () => wire.handoffs.some((h) => h.from === b && h.kind === "action" && h.status === "pending"), 180_000);
  const h = wire.handoffs.find((x) => x.from === b && x.kind === "action" && x.status === "pending")!;
  check(!childOf(b), "nothing started before the approval");
  check(/asks to start a sub-session/.test(h.summary), "the card is the daemon's", h.summary);
  send({ t: "handoff_decide", id: h.id, decision: "approve" });
  await waitFor("the approved sub-session", () => !!childOf(b), 120_000);
  const c2 = childOf(b)!.id;
  await waitFor("its outcome", () => !!wire.handoffs.find((x) => x.id === h.id)?.outcome, 60_000);
  check(wire.handoffs.find((x) => x.id === h.id)!.outcome === "executed", "the request ran once approved");
  check(wire.sessions.filter((s) => s.parentId === b).length === 1, "exactly one sub-session");
  check((of(b, "agent_action").at(-1)?.data as { approvedBy?: string } | undefined)?.approvedBy !== undefined, "the audit names who approved it");
  await waitFor("its turn", () => of(c2, "turn_end").length > 0, 180_000);
  send({ t: "close", session: c2 });
  await waitFor("archived", () => state(c2) === "closed", 60_000);
  check(true, "the approved sub-session ran and was archived");
} catch (err) {
  check(false, err instanceof Error ? err.message : String(err));
} finally {
  ws.close();
  await stopDaemon(daemon);
  // the agent left transcripts for the scratch worktrees in Claude's folder: they are ours, remove them
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
  const tag = path.basename(root).replace(/[^A-Za-z0-9]/g, "-");
  for (const d of readdirSync(projects)) if (d.includes(tag)) rmSync(path.join(projects, d), { recursive: true });
  rmSync(root, { recursive: true, force: true });
}
finish();
