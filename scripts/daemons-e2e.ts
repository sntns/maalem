// Messages between the sessions of two daemons of one account: a real relay (memory store, fake GitHub), two real daemons, the
// scripted agent. The daemons reach each other directly (WebRTC); the message waits for a person on the receiving one.
// usage: bun scripts/daemons-e2e.ts
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { GithubOAuth } from "../packages/relay/src/github.js";
import { startRelayServer } from "../packages/relay/src/server.js";
import { MemoryStore } from "../packages/relay/src/store.js";
import { check, finish, log, makeRepo, ownerToken, startDaemon, stopDaemon, wait, type Daemon } from "./lib/e2e.js";
import { Wire } from "./lib/wire.js";

const RELAY_PORT = 4395;
const PORTS = { laptop: 4397, server: 4398 };
const root = mkdtempSync(path.join(os.tmpdir(), "maalem-daemons-e2e-"));

const gh = Bun.serve({ port: 0, async fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/authorize") return Response.redirect(`${u.searchParams.get("redirect_uri")}?code=good&state=${u.searchParams.get("state")}`, 302);
  if (u.pathname === "/token") return Response.json({ access_token: "gho_ok" });
  if (u.pathname === "/user") return Response.json({ id: 7, login: "ana", name: "Ana", avatar_url: "" });
  return new Response("", { status: 404 });
} });
const relayBase = `http://127.0.0.1:${RELAY_PORT}`;
const relay = startRelayServer({
  config: { port: RELAY_PORT, publicUrl: relayBase, previewUrl: `http://preview.localhost:${RELAY_PORT}`, uiDir: path.resolve("packages/ui/dist"), github: { clientId: "c", clientSecret: "s" }, sessionSecret: "e2e-secret", mongoUri: undefined, mongoDb: undefined, ice: { stun: [], relayFallback: false }, stunPort: 0 },
  store: new MemoryStore(),
  github: new GithubOAuth({ clientId: "c", clientSecret: "s", authorizeUrl: `http://127.0.0.1:${gh.port}/authorize`, tokenUrl: `http://127.0.0.1:${gh.port}/token`, apiUrl: `http://127.0.0.1:${gh.port}` }),
});

const cookieOf = (r: Response, name: string) => r.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => c.startsWith(`${name}=`));
const start = await fetch(`${relayBase}/auth/github?return=/`, { redirect: "manual" });
const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
const cookie = cookieOf(await fetch(`${relayBase}/auth/github/callback?code=good&state=${state}`, { redirect: "manual", headers: { cookie: cookieOf(start, "maalem_relay_state")! } }), "maalem_relay")!;

interface Machine {
  daemon: Daemon;
  page: Wire;
  session: string;
}

/** A daemon with one session of the scripted agent, paired with the account. */
async function machine(name: keyof typeof PORTS): Promise<Machine> {
  const dataDir = path.join(root, name);
  const repo = makeRepo(path.join(root, `repo-${name}`));
  const { mkdirSync } = await import("node:fs");
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(path.join(dataDir, "config.json"), JSON.stringify({ extensions: { config: { "acp-custom": { agents: [{ id: "scripted", label: "Scripted agent", command: "bun", args: [path.resolve("packages/daemon/fixtures/scripted-agent.ts")] }] } } } }));
  const daemon = await startDaemon({ port: PORTS[name], dataDir });
  const page = new Wire({ port: PORTS[name], token: ownerToken(dataDir) });
  await page.opened();
  page.send({ t: "workspace_create", name });
  await page.until("workspace", () => page.workspaces.length > 0);
  const ws = page.workspaces[0]!;
  page.send({ t: "workspace_add_repo", id: ws.id, path: repo });
  page.send({ t: "hello", workspaceId: ws.id, cursors: {} });
  await page.until("repo registered", () => page.workspaces[0]!.repoIds.length === 1);
  page.send({ t: "create", workspaceId: ws.id, agent: "scripted" });
  await page.until("session", () => page.sessions.length === 1 && page.sessions[0]!.state === "idle");

  let code = "";
  page.onMessage = (m) => {
    if (m.t === "relay_status" && m.status.state === "pairing") code = m.status.code;
  };
  page.send({ t: "relay_connect", url: relayBase });
  await page.until("pairing code", () => !!code);
  await fetch(`${relayBase}/pair`, { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded" }, body: `code=${code}` });
  await page.until("online", () => relay.hub.onlineCount().daemons >= (name === "laptop" ? 1 : 2), 20_000);
  log(`${name} paired`);
  return { daemon, page, session: page.sessions[0]!.id };
}

const events = (m: Machine, kind: string) => m.page.eventsOf(m.session).filter((e) => e.kind === kind).map((e) => e.data as Record<string, any>);
const said = (m: Machine) => events(m, "update").filter((d) => d.sessionUpdate === "agent_message_chunk").map((d) => d.content.text as string).join("");

let laptop: Machine | undefined;
let server: Machine | undefined;
try {
  laptop = await machine("laptop");
  server = await machine("server");
  await wait(500); // the service tells each daemon about the other

  const daemons = (await (await fetch(`${relayBase}/api/daemons`, { headers: { cookie } })).json()).daemons as { id: string }[];
  // the id of the server daemon is the one the laptop does not have: ask by trying the other side of each
  const relayId = async (dataDir: string) => ((await Bun.file(path.join(dataDir, "relay.json")).json()) as { daemonId: string }).daemonId;
  const serverId = await relayId(path.join(root, "server"));
  const laptopId = await relayId(path.join(root, "laptop"));
  check(daemons.length === 2, "the account has two daemons");

  laptop.page.send({ t: "prompt", session: laptop.session, text: `message ${server.session}@${serverId} hello from the laptop` });
  await server.page.until("held message", () => server!.page.handoffs.some((h) => h.status === "pending"), 30_000);
  const held = server.page.handoffs.find((h) => h.status === "pending")!;
  check(held.from === `${laptop.session}@${laptopId}` && held.to === server.session && held.text === "hello from the laptop", "the message waits on the other machine", held.summary);
  await laptop.page.until("sender told", () => said(laptop!).includes("must approve"), 20_000);
  check(events(server, "message_received").length === 0, "nothing reached the other agent before a person said so");

  if (process.argv.includes("--hold")) {
    // to look at the waiting message in a browser
    console.log(`HOLDING: http://127.0.0.1:${PORTS.server}/#token=${ownerToken(path.join(root, "server"))} ; Ctrl-C to stop`);
    await new Promise(() => {});
  }

  server.page.send({ t: "handoff_decide", id: held.id, decision: "approve" });
  await server.page.until("delivered", () => said(server!).includes("hello from the laptop"), 20_000);
  check(said(server).includes("on another machine"), "the receiving agent is told where it comes from");
  await laptop.page.until("decision back", () => events(laptop!, "handoff_decided").some((d) => d.handoffId === held.id && d.decision === "approve"), 30_000);
  check(true, "the sender's thread learns that it was approved");

  laptop.page.send({ t: "remote_sessions" });
  await laptop.page.until("remote sessions", () => laptop!.page.remoteSessions.length > 0, 30_000);
  const far = laptop.page.remoteSessions.find((s) => s.id === server!.session);
  check(far?.daemon === serverId, "the sessions of the other machine can be listed", far?.machine ?? "");
  laptop.page.send({ t: "link_add", workspaceId: laptop.page.workspaces[0]!.id, from: { kind: "maalem", id: laptop.session }, to: { kind: "remote", daemon: serverId, id: server.session }, kind: "depends-on" });
  await laptop.page.until("link", () => laptop!.page.links.length === 1);
  check(laptop.page.links[0]!.to.kind === "remote", "a session of another machine can be linked");
  laptop.page.send({ t: "prompt", session: laptop.session, text: "peers" });
  await laptop.page.until("peers", () => said(laptop!).includes("linked: you depend on it"), 30_000);
  check(true, "peers tells the agent about the link");

  await server.page.until("other end", () => server!.page.links.length === 1, 20_000);
  const back = server.page.links[0]!;
  check(back.from.kind === "remote" && back.from.id === laptop.session && back.to.id === server.session && back.kind === "depends-on", "the other machine has the link too");
  await server.page.until("free", () => server!.page.sessions[0]!.state === "idle", 30_000);
  laptop.page.send({ t: "prompt", session: laptop.session, text: `message ${server.session}@${serverId} straight through` });
  await server.page.until("delivered at once", () => said(server!).includes("straight through"), 30_000);
  check(server.page.handoffs.every((h) => h.status !== "pending"), "between linked sessions the message goes without a person");

  server.page.send({ t: "link_delete", id: back.id });
  await laptop.page.until("removed on both", () => laptop!.page.links.length === 0 && server!.page.links.length === 0, 30_000);
  check(true, "removing it on one machine removes it on both");

  // the direct connection that is open goes on without the service
  relay.stop();
  await wait(1500);
  laptop.page.remoteSessions = [];
  laptop.page.send({ t: "remote_sessions" });
  await laptop.page.until("listed without the service", () => laptop!.page.remoteSessions.some((s) => s.id === server!.session), 20_000);
  check(true, "with the service stopped, the other machine is still reached over the open connection");
} catch (e) {
  check(false, "the run", e instanceof Error ? e.message : String(e));
} finally {
  for (const m of [laptop, server]) {
    if (!m) continue;
    m.page.ws.close();
    await stopDaemon(m.daemon);
  }
  try {
    relay.stop();
  } catch {
    /* stopped above */
  }
  gh.stop(true);
}
finish();
