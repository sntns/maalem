// Signing in to the hosted service from the desktop app, through the system's browser: a real service (memory store, made-up GitHub), the
// real app, and a browser played by this script (the app's `shell.openExternal` is replaced: nothing opens on this machine). Then the
// same against a service from before it, where the app must sign in in its own window.
// usage: bun run e2e:desktop-sign-in   (opens a window for a few seconds; needs `bun run build:ui` and the Electron binary; no agent)
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { GithubOAuth } from "../packages/relay/src/github.js";
import { startRelayServer } from "../packages/relay/src/server.js";
import { MemoryStore } from "../packages/relay/src/store.js";
import { check, exited, finish, wait } from "./lib/e2e.js";

const PORT = 4520 + Math.floor(Math.random() * 40);
const SERVICE = `http://127.0.0.1:${PORT}`;
const INSPECT = PORT + 100;
const root = mkdtempSync(path.join(os.tmpdir(), "maalem-sign-in-"));
const data = path.join(root, "data");
mkdirSync(data);
writeFileSync(path.join(data, "desktop.json"), JSON.stringify({ daemon: false }));

const gh = Bun.serve({ port: 0, fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/authorize") return Response.redirect(`${u.searchParams.get("redirect_uri")}?code=good&state=${u.searchParams.get("state")}`, 302);
  if (u.pathname === "/token") return Response.json({ access_token: "gho_made_up" });
  if (u.pathname === "/user") return Response.json({ id: 7, login: "ana", name: "Ana" });
  return new Response("", { status: 404 });
} });
const at = `http://127.0.0.1:${gh.port}`;
const relay = startRelayServer({
  config: { port: 0, publicUrl: SERVICE, uiDir: path.resolve("packages/ui/dist"), github: { clientId: "c", clientSecret: "s" }, sessionSecret: "e2e-secret", mongoUri: undefined, mongoDb: undefined, ice: { stun: [], relayFallback: false }, stunPort: 0 },
  store: new MemoryStore(),
  github: new GithubOAuth({ clientId: "c", clientSecret: "s", authorizeUrl: `${at}/authorize`, tokenUrl: `${at}/token`, apiUrl: at }),
});
/** In front of the service: what it was before this way of signing in, when asked. */
let before = false;
const front = Bun.serve({ port: PORT, hostname: "127.0.0.1", fetch(req) {
  const u = new URL(req.url);
  if (before && u.pathname.startsWith("/auth/desktop")) return new Response("not found", { status: 404 });
  return fetch(`http://127.0.0.1:${relay.port}${u.pathname}${u.search}`, { method: req.method, headers: req.headers, body: req.body, redirect: "manual" });
} });

const electron = createRequire(path.resolve("packages/desktop/package.json"))("electron") as string;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("MAALEM") && k !== "ELECTRON_RUN_AS_NODE"));
const launch = () => {
  const child = spawn(electron, [`--inspect=${INSPECT}`, path.resolve("packages/desktop"), `--user-data-dir=${path.join(root, "profile")}`], { env: { ...env, MAALEM_DATA: data, MAALEM_SERVICE: SERVICE }, stdio: ["ignore", "ignore", "pipe"] });
  // without what Node says of each look this script takes at the main process
  child.stderr.on("data", (d) => { for (const l of String(d).split("\n")) if (l && !/^(Debugger |For help, see)/.test(l)) console.error(`  [app] ${l}`); });
  return child;
};

/** Runs code in the app's main process, where `electron` is at hand. */
async function inApp<T>(expression: string): Promise<T> {
  const [main] = (await (await fetch(`http://127.0.0.1:${INSPECT}/json/list`)).json()) as { webSocketDebuggerUrl: string }[];
  const ws = new WebSocket(main!.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  return new Promise<T>((resolve, reject) => {
    setTimeout(() => reject(new Error(`no answer from the app to: ${expression}`)), 5000).unref();
    ws.onmessage = (m) => {
      const { result, error } = JSON.parse(String(m.data)) as { error?: { message: string }; result: { result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } } };
      if (error) reject(new Error(error.message)); // the app is still starting
      else if (result.exceptionDetails) reject(new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text));
      else resolve(result.result.value);
    };
    ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: `(async () => { const electron = process.mainModule.require("electron"); return (${expression}); })()`, awaitPromise: true, returnByValue: true } }));
  }).finally(() => ws.close()) as Promise<T>;
}
const inPage = <T>(js: string) => inApp<T>(`await electron.BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(${JSON.stringify(js)}, true)`);
async function until<T>(what: string, f: () => Promise<T | undefined | false>, ms = 15_000): Promise<T> {
  for (const t = Date.now(); ; await wait(100)) {
    const v = await f().catch(() => undefined);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error(`timeout waiting for: ${what}`);
  }
}
const me = () => inPage<{ status: number; login?: string }>(`fetch("/api/me").then(async (r) => ({ status: r.status, login: (await r.json()).user?.login }))`);
const clickSignIn = () => inPage(`document.querySelector('a[href="/auth/github"]').click(); 1`);
const signInPage = () => until("the sign-in page", () => inPage<boolean>(`!!document.querySelector('a[href="/auth/github"]')`));
const opened = () => inApp<string[]>("globalThis.opened ?? []");
const openings = (n: number) => until(`${n} page(s) in the browser`, async () => { const o = await opened(); return o.length >= n && o; });

/** The system's browser: follows redirects with cookies of its own, and stops at what it cannot answer by itself. */
function browser() {
  const jar = new Map<string, string>();
  return async (url: string, init: RequestInit = {}): Promise<{ url: string; status: number; text: string }> => {
    for (let to = url, how = init; ; how = {}) {
      const r = await fetch(to, { ...how, redirect: "manual", headers: { ...how.headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
      for (const c of r.headers.getSetCookie()) jar.set(c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1).split(";")[0]!);
      const next = r.headers.get("location");
      if (!next) return { url: to, status: r.status, text: await r.text() };
      to = new URL(next, to).href;
    }
  };
}
const approve = (visit: ReturnType<typeof browser>, page: string) =>
  visit(`${SERVICE}/auth/desktop`, { method: "POST", headers: { origin: SERVICE }, body: new URLSearchParams([...page.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!])) });
/** Whether the page has the top of the window to itself, as it says (`lib/titlebar.ts`). */
const noTitleBar = () => inPage<boolean>(`document.documentElement.classList.contains("titlebar")`);
const mac = process.platform === "darwin";

let app: ChildProcess | undefined;
try {
  app = launch();
  await until("the app", () => inApp<boolean>("electron.BrowserWindow.getAllWindows().length === 1"));
  await inApp(`(globalThis.opened = [], electron.shell.openExternal = async (url) => void globalThis.opened.push(url), 1)`);
  await signInPage();
  await inApp(`(electron.BrowserWindow.getAllWindows()[0].setBounds({ x: 140, y: 120, width: 1100, height: 720 }), 1)`);

  await wait(500);
  // not the size just asked for: a tiling window manager has its own idea
  const sizeNow = () => inApp<string>("JSON.stringify(electron.BrowserWindow.getAllWindows().map((w) => w.getSize()))");
  const size = await sizeNow();

  await clickSignIn();
  const [asked] = await openings(1);
  check(asked!.startsWith(`${SERVICE}/auth/desktop?`), "the sign-in opens in the system's browser");
  check((await inPage<string>("location.pathname")) === "/" && (await me()).status === 401, "the app's window stays where it is, signed out");

  const visit = browser();
  const consent = await visit(asked!);
  check(consent.text.includes("Continue as ana"), "the browser signs in with GitHub, then asks the person");
  check((await me()).status === 401, "nothing reaches the app before that click");
  const fake = new URL(asked!);
  const forged = await visit(`http://127.0.0.1:${fake.searchParams.get("port")}/callback?code=${"x".repeat(43)}&state=${"y".repeat(43)}`);
  check(forged.status === 400 && (await me()).status === 401, "somebody else's link to the app is refused");

  const end = await approve(visit, consent.text);
  check(end.status === 200 && end.url.startsWith("http://127.0.0.1:"), "the browser ends on the app's own page", `(${end.status})`);
  const signed = await until("the app to be signed in", async () => { const m = await me(); return m.status === 200 && m; });
  check(signed.login === "ana", "the app has the session");
  check(await inApp<boolean>(`(await electron.session.defaultSession.cookies.get({ name: "maalem_relay" })).some((c) => c.httpOnly && c.session === false)`), "its cookie is kept between runs, out of the pages' reach");
  await until("Maalem's page", () => inPage<boolean>(`!!document.querySelector('meta[name="maalem-window"]')`));
  check((await noTitleBar()) === mac, mac ? "its window has Maalem's own top, without starting the app over" : "its window keeps the system's title bar");
  check(await until("the window to settle", async () => (await sizeNow()) === size, 5000).catch(() => false), "there is still one window, of the same size", `${size} ${await sizeNow()}`);
  check((await visit(end.url).then(() => false, () => true)), "nobody listens any more");

  before = true;
  await inApp(`(await electron.session.defaultSession.clearStorageData(), await electron.BrowserWindow.getAllWindows()[0].loadURL(${JSON.stringify(SERVICE)}), 1)`);
  await signInPage();
  await clickSignIn();
  await until("the sign-in in the window", async () => (await me()).status === 200);
  check((await opened()).length === 1, "with a service from before, the app signs in in its own window");

  before = false;
  await inApp(`(await electron.session.defaultSession.clearStorageData(), await electron.BrowserWindow.getAllWindows()[0].loadURL(${JSON.stringify(SERVICE)}), 1)`);
  await signInPage();
  await inPage(`window.open("/pair?code=AAAA-BBBB", "_blank"); 1`);
  const [, second] = await openings(2);
  check(!!second?.startsWith(`${SERVICE}/auth/desktop?`), "a page that needs the sign-in asks for it in the browser too");
  await approve(visit, (await visit(second!)).text);
  const pair = `electron.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/pair?code=AAAA-BBBB"))`;
  await until("the page that was asked for", () => inApp<boolean>(`!!${pair}`));
  check(true, "and comes back to that page once signed in");
  if (mac) check(await inApp<boolean>(`(({ y }, c) => c.y > y)(${pair}.getBounds(), ${pair}.getContentBounds())`), "its window has a title bar to move it by: that page has none of its own");
  await until("the other window", () => inApp<boolean>(`(await Promise.all(electron.BrowserWindow.getAllWindows().map((w) => w.webContents.executeJavaScript('!!document.querySelector("meta[name=maalem-window]")')))).filter(Boolean).length === 1`));
  check(true, "the app's own window is signed in with it");
} catch (e) {
  check(false, e instanceof Error ? e.message : String(e));
} finally {
  app?.kill("SIGTERM");
  if (app) await exited(app);
  relay.stop();
  front.stop(true);
  gh.stop(true);
  rmSync(root, { recursive: true, force: true });
}
finish();
