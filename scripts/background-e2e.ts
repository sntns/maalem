// What a session says while its agent is not done, with the real agent (a little quota): it hands the turn back with a subagent and a
// watch still running, is woken by them without a prompt, and only then is done.
// usage: bun scripts/background-e2e.ts
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Wire } from "./lib/wire.js";
import { check, finish, log, makeRepo, ownerToken, startDaemon, stopDaemon } from "./lib/e2e.js";

const PORT = 4394;
const root = mkdtempSync(path.join(os.tmpdir(), "maalem-background-"));
const dataDir = path.join(root, "data");
const repo = makeRepo(path.join(root, "repo"));
const daemon = await startDaemon({ port: PORT, dataDir });
const wire = new Wire({ port: PORT, token: ownerToken(dataDir) });
const send = (o: unknown) => wire.ws.send(JSON.stringify(o));
const waitFor = async (what: string, ok: () => boolean, ms = 60_000) => {
  for (const end = Date.now() + ms; !ok(); await new Promise((r) => setTimeout(r, 50))) if (Date.now() > end) throw new Error(`timeout waiting for: ${what}`);
};
/** Every different thing the list said of the session, in order: what a person saw. */
const seen: string[] = [];
wire.onMessage = (m) => {
  if (m.t === "error") log("daemon error:", m.message);
  const s = m.t === "sessions" ? m.list[0] : undefined;
  if (!s) return;
  const said = s.state !== "idle" ? s.state : s.ownTurn ? "own turn" : s.background?.some((b: { returns: boolean }) => b.returns) ? `waits ${s.background.map((b: { kind: string }) => b.kind).sort().join("+")}` : "done";
  if (seen.at(-1) !== said) (seen.push(said), log(said));
};

try {
  await new Promise((r) => wire.ws.once("open", r));
  send({ t: "hello", cursors: {} });
  send({ t: "workspace_create", name: "demo" });
  await waitFor("workspace", () => wire.workspaces.length === 1);
  const w = wire.workspaces[0]!;
  send({ t: "workspace_add_repo", id: w.id, path: repo });
  await waitFor("repo", () => wire.workspaces[0]!.repoIds.length === 1);
  send({ t: "hello", workspaceId: w.id, cursors: {} });
  send({ t: "create", workspaceId: w.id });
  await waitFor("session", () => wire.sessions[0]?.state === "idle");
  const id = wire.sessions[0]!.id;
  send({ t: "session_config", session: id, configId: "mode", value: "bypassPermissions" });
  seen.length = 0;
  send({ t: "prompt", session: id, text: "Use the Monitor tool once, with the command `sleep 12; echo ready`, description \"the build\" and a timeout of 60 seconds. Then end your turn at once without waiting: say only \"started\". When it reports or ends, say only \"seen\"." });
  await waitFor("the end of the turn", () => (wire.events[id] ?? []).some((e) => e.kind === "turn_end"));
  await waitFor("what it waits for", () => seen.some((s) => s.startsWith("waits")), 5_000);
  check(seen.join(" > ") === "working > waits monitor", "handing the turn back does not read as done", seen.join(" > "));
  await waitFor("the agent woken", () => seen.includes("own turn"));
  await waitFor("the end", () => seen.at(-1) === "done");
  check(!seen.slice(0, -1).includes("done"), "it reads as done only once nothing is left", seen.join(" > "));
  const phases = (wire.events[id] ?? []).filter((e) => e.kind === "own_turn").map((e) => e.data.phase);
  check(phases.length >= 2 && phases.every((p: string, i: number) => p === (i % 2 ? "end" : "start")), "each turn it took alone has its start and its end in the log", phases.join(" "));
} catch (e) {
  check(false, e instanceof Error ? e.message : String(e), seen.join(" > "));
} finally {
  await stopDaemon(daemon);
  // the agent left transcripts for the scratch worktree in Claude's folder: they are ours, remove them
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
  for (const d of readdirSync(projects)) if (d.includes(path.basename(root).replace(/[^A-Za-z0-9]/g, "-"))) rmSync(path.join(projects, d), { recursive: true });
  rmSync(root, { recursive: true, force: true });
}
finish();
