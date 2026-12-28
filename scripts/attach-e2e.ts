// Attachments with the real agent (one short turn, a little quota): a picture and a text file sent with the first prompt reach Claude
// through the adapter (an `image` block and an embedded resource), the log names them without their bytes, and the page can fetch them.
// usage: bun scripts/attach-e2e.ts
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { Wire } from "./lib/wire.js";
import { log, check, finish, startDaemon } from "./lib/e2e.js";

const PORT = 4397;
const root = mkdtempSync(path.join(os.tmpdir(), "maalem-attach-"));
const dataDir = path.join(root, "data");
const repo = path.join(root, "repo");
const git = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { stdio: "ignore" });
execFileSync("git", ["init", "-q", "-b", "main", repo]);
writeFileSync(path.join(repo, "README.md"), "# scratch\n");
git("add", "-A");
git("commit", "-qm", "init");

/** A 32×32 PNG of one colour. */
function png(r: number, g: number, b: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(Bun.hash.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(32, 0);
  ihdr.writeUInt32BE(32, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 32 }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(Array(32).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

const daemon = await startDaemon({ port: PORT, dataDir });
const wire = new Wire({ port: PORT, token: readFileSync(path.join(dataDir, "owner.token"), "utf8").trim() });
const ws = wire.ws;
const errors: string[] = [];
let fetched: { found: boolean; data?: string } | undefined;
wire.onMessage = (m) => {
  if (m.t === "error") (errors.push(m.message), log("daemon error:", m.message));
  if (m.t === "attachment") fetched = m;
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
  await waitFor("workspace", () => wire.workspaces.length === 1);
  const w = wire.workspaces[0]!;
  send({ t: "workspace_add_repo", id: w.id, path: repo });
  await waitFor("repo in workspace", () => wire.workspaces[0]!.repoIds?.length === 1);
  send({ t: "hello", workspaceId: w.id, cursors: {} });
  const picture = png(220, 20, 20).toString("base64");
  send({
    t: "create",
    workspaceId: w.id,
    prompt: "Answer with exactly two lowercase words separated by a space: the colour of the attached picture, then the codeword written in notes.txt. Use no tool.",
    attachments: [
      { name: "square.png", mime: "image/png", data: picture },
      { name: "notes.txt", mime: "text/plain", data: Buffer.from("The codeword is: pelican\n").toString("base64") },
    ],
  });
  await waitFor("session", () => wire.sessions.length === 1);
  const id = wire.sessions[0]!.id;
  const evs = () => wire.eventsOf(id);
  await waitFor("the turn", () => evs().some((e) => e.kind === "turn_end") || errors.length > 0, 120_000);
  const said = evs().find((e) => e.kind === "user_prompt");
  check(said?.data.attachments?.map((a: { name: string }) => a.name).join() === "square.png,notes.txt", "the prompt names its two attachments", JSON.stringify(said?.data.attachments));
  check(!JSON.stringify(evs()).includes(picture), "the picture's bytes are not in the log");
  const answer = evs().filter((e) => e.kind === "update" && e.data.sessionUpdate === "agent_message_chunk").map((e) => e.data.content?.text ?? "").join("").toLowerCase();
  log("answer:", answer);
  check(/red/.test(answer), "the agent saw the picture", answer);
  check(/pelican/.test(answer), "the agent read the text file", answer);
  check(!errors.length, "no error", errors.join("; "));
  send({ t: "attachment", session: id, id: said!.data.attachments[0].id });
  await waitFor("the picture", () => !!fetched, 10_000);
  check(fetched?.found === true && fetched.data === picture, "the page can fetch the picture");
} catch (err) {
  check(false, err instanceof Error ? err.message : String(err));
} finally {
  ws.close();
  daemon.kill("SIGINT");
  await new Promise((r) => (daemon.exitCode !== null ? r(null) : daemon.once("exit", r)));
  // the agent left a transcript for the scratch worktree in Claude's folder: it is ours, remove it
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
  for (const d of readdirSync(projects)) if (d.includes(path.basename(root).replace(/[^A-Za-z0-9]/g, "-"))) rmSync(path.join(projects, d), { recursive: true });
  rmSync(root, { recursive: true });
}
finish();
