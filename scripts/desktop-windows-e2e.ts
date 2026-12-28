// The desktop app's windows, one per workspace: a workspace that has a window is brought forward, the windows come back at the next
// start where they were (inside a display that exists), and a daemon that stops takes them all away, "Try again" giving them back.
// usage: bun run e2e:desktop-windows   (opens windows for a few seconds; needs `bun run build:ui` and the Electron binary; no agent)
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { Wire } from "./lib/wire.js";

const PORT = 4420 + Math.floor(Math.random() * 40);
const DEBUG = PORT + 100;
const HERE = `http://127.0.0.1:${PORT}`;
const root = mkdtempSync(path.join(os.tmpdir(), "maalem-windows-"));
const data = path.join(root, "data"), profile = path.join(root, "profile");
mkdirSync(data);
const electron = createRequire(path.resolve("packages/desktop/package.json"))("electron") as string;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("MAALEM") && k !== "ELECTRON_RUN_AS_NODE"));
const launch = () => spawn(electron, [path.resolve("packages/desktop"), `--user-data-dir=${profile}`], { env: { ...env, PORT: String(PORT), MAALEM_DATA: data, MAALEM_BUN: process.execPath, MAALEM_OWNER: "Tester", MAALEM_DEBUG_PORT: String(DEBUG) }, stdio: ["ignore", "ignore", "inherit"] });

let failed = 0;
const check = (ok: boolean, what: string, extra = "") => (console.log(`${ok ? "PASS" : "FAIL"}  ${what}${ok ? "" : ` ${extra}`}`), ok || failed++);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 20_000) {
  for (const t = Date.now(); !(await ok()); await wait(100)) if (Date.now() - t > ms) throw new Error(`timeout waiting for: ${what}`);
}
interface Page { id: string; type: string; title: string; url: string; webSocketDebuggerUrl: string }
const pages = async (): Promise<Page[]> => fetch(`http://127.0.0.1:${DEBUG}/json/list`, { signal: AbortSignal.timeout(500) }).then(async (r) => ((await r.json()) as Page[]).filter((t) => t.type === "page"), () => []);
const shown = async () => (await pages()).map((p) => new URL(p.url).search).sort();
const showing = (want: string[]) => async () => JSON.stringify(await shown()) === JSON.stringify([...want].sort());
/** Runs code in a page as if the person had clicked. */
async function run<T>(page: Page, expression: string): Promise<T> {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const answer = new Promise<T>((r) => (ws.onmessage = (m) => r((JSON.parse(String(m.data)) as { result?: { result?: { value: T } } }).result?.result?.value as T)));
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, userGesture: true, awaitPromise: true, returnByValue: true } }));
  return answer.finally(() => ws.close());
}
const key = async (page: Page, k: string, code: number, text?: string) => {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  for (const type of ["keyDown", "keyUp"]) ws.send(JSON.stringify({ id: 1, method: "Input.dispatchKeyEvent", params: { type, key: k, code: k, windowsVirtualKeyCode: code, ...(text && type === "keyDown" ? { text } : {}) } }));
  await wait(200);
  ws.close();
};
const file = path.join(profile, "windows.json");
type Saved = { daemon: string; windows: { search: string; bounds: { x: number; y: number; width: number; height: number } }[] };
const saved = (): Saved => JSON.parse(readFileSync(file, "utf8")) as Saved;
const gone = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
/** In the workspace menu of a page: the line of `name`, by its own button. */
const openFromMenu = (page: Page, name: string) => run<string>(page, `(async () => {
  const pause = () => new Promise((r) => setTimeout(r, 400));
  document.querySelector(".window-nav-title button[aria-haspopup=menu]").click();
  await pause();
  const line = [...document.querySelectorAll("[role=menu] [data-line]")].find((x) => x.innerText.startsWith(${JSON.stringify(name)}));
  line.dispatchEvent(new MouseEvent("mouseenter"));
  await pause();
  const button = line.querySelectorAll("button")[1], said = button.innerText.trim();
  button.click();
  return said;
})()`);

let app: ChildProcess | undefined;
try {
  app = launch();
  await until("the first window", async () => (await pages()).some((p) => p.url.startsWith(HERE)));
  const p = new Wire({ port: PORT, token: readFileSync(path.join(data, "owner.token"), "utf8").trim() });
  await p.opened();
  for (const name of ["one", "two", "three"]) {
    p.send({ t: "workspace_create", name });
    await p.until(name, () => p.workspaces.some((w) => w.name === name));
  }
  const id = (name: string) => `?w=${p.workspaces.find((w) => w.name === name)!.id}`;
  p.ws.close();
  await until("the first workspace", showing([id("one")]));
  check(true, "the address of the window says its workspace");

  const [one] = await pages();
  const first = await openFromMenu(one!, "two");
  await until(`the second window ("${first}")`, showing([id("one"), id("two")]));
  check(true, `another workspace opens in its own window ("${first}")`);
  await wait(1500); // its page tells the others that it is there
  const again = await openFromMenu(one!, "two");
  await wait(1500);
  check(await showing([id("one"), id("two")])() && again !== first, `asked again, no second window ("${again}")`, JSON.stringify(await shown()));
  const two = (await pages()).find((x) => x.url.endsWith(id("two")))!;
  check(await run<boolean>(two, "document.hasFocus()"), "its window came forward");
  await run(one!, `window.open("${HERE}/?w=x\\u0026evil=1".replace("${PORT}", "1"), "_blank"); 1`).catch(() => undefined);
  check(await showing([id("one"), id("two")])(), "an address of another origin opens no window of the app");

  const second = launch(); // the app opened again
  await until("the second start to give way", () => gone(second), 10_000);
  check(await showing([id("one"), id("two")])(), "opened again while it runs, the app keeps its windows");

  app.kill("SIGTERM");
  await until("the app to quit", () => gone(app!));
  check(saved().windows.map((w) => w.search).join() === [id("one"), id("two")].join(), "both windows are remembered, the last used last", JSON.stringify(saved()));

  const before = saved();
  before.windows[0]!.bounds = { x: 120, y: 90, width: 900, height: 640 };
  before.windows[1]!.bounds = { x: 90_000, y: 90_000, width: 900, height: 640 };
  writeFileSync(file, JSON.stringify(before));
  app = launch();
  await until("both windows back", showing([id("one"), id("two")]));
  await wait(2500);
  check(true, "at the next start both windows are back");

  const [daemon] = execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" }).split("\n").map((l) => l.trim().split(/\s+/)).filter((l) => Number(l[1]) === app!.pid && l.includes("--stdin-control"));
  process.kill(Number(daemon![0]), "SIGKILL");
  await until("the reason", async () => { const l = await pages(); return l.length === 1 && l[0]!.url.startsWith("data:"); }, 10_000);
  check(true, "a daemon that goes away takes every window with it, and one says why");
  const [a, b] = saved().windows.map((w) => w.bounds);
  check(a!.x === 120 && a!.y === 90 && a!.width === 900, "one was where it had been", JSON.stringify(a));
  check(b!.x < 20_000 && b!.y < 20_000 && b!.width === 900, "the other, left on a display that is gone, was on one that exists", JSON.stringify(b));

  const failing = app;
  const [why] = await pages();
  // "Quit" is the link before it: a key pressed before the page is ready is lost, and Enter would then quit
  await until('"Try again" to have the focus', async () => (await run<string>(why!, "document.activeElement?.className ?? ''")) === "main" || (await key(why!, "Tab", 9), false), 5000);
  await key(why!, "Enter", 13, "\r"); // "Try again"
  await until("the app to end", () => gone(failing));
  await until("the windows after a new try", showing([id("one"), id("two")]));
  check(true, '"Try again" gives both windows back');
} catch (e) {
  check(false, e instanceof Error ? e.message : String(e), JSON.stringify(await shown().catch(() => [])));
} finally {
  // a relaunched app is not our child: found by its profile
  const mains = () => execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" }).split("\n").filter((l) => l.includes(`--user-data-dir=${profile}`) && !l.includes("--type=")).map((l) => Number.parseInt(l, 10));
  for (const pid of mains()) process.kill(pid, "SIGTERM");
  await until("every app process to end", () => mains().length === 0).catch((e: Error) => check(false, e.message));
  rmSync(root, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
process.exit(failed ? 1 : 0);
