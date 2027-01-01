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
const launch = () => spawn(electron, [`--inspect=${DEBUG + 100}`, path.resolve("packages/desktop"), `--user-data-dir=${profile}`], { env: { ...env, PORT: String(PORT), MAALEM_DATA: data, MAALEM_BUN: process.execPath, MAALEM_OWNER: "Tester", MAALEM_DEBUG_PORT: String(DEBUG) }, stdio: ["ignore", "ignore", "inherit"] });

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
/** Runs code in a page as if the person had clicked; what it throws is thrown here. `front`: brought to the front and kept from losing the focus meanwhile (somebody works on this machine), as an open menu closes with it. */
async function run<T>(page: Page, expression: string, front = false): Promise<T> {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  type Answer = { id?: number; result?: { result?: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } } };
  const answer = new Promise<T>((resolve, reject) => {
    ws.onclose = () => reject(new Error("the page went away"));
    ws.onmessage = (m) => {
      const { id, result } = JSON.parse(String(m.data)) as Answer;
      if (id !== 1) return;
      const thrown = result?.exceptionDetails;
      if (thrown) reject(new Error(thrown.exception?.description ?? thrown.text));
      else resolve(result?.result?.value as T);
    };
  });
  if (front) for (const [id, method, params] of [[2, "Page.bringToFront", {}], [3, "Emulation.setFocusEmulationEnabled", { enabled: true }]] as const) ws.send(JSON.stringify({ id, method, params }));
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, userGesture: true, awaitPromise: true, returnByValue: true } }));
  return answer.finally(() => ws.close());
}
/** Clicks the app's own File → "Open another workspace in a window", in its main process (no page can). */
const newWindow = async () => {
  const [main] = (await (await fetch(`http://127.0.0.1:${DEBUG + 100}/json/list`)).json()) as Page[];
  await run(main!, `process.mainModule.require("electron").Menu.getApplicationMenu().items.flatMap((i) => i.submenu?.items ?? []).find((i) => i.accelerator === "CmdOrCtrl+Shift+N").click(); 1`);
};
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
/**
 * In the workspace menu of a page: the line of `name`, by its own button, or the line itself (`plain`). The menu closes when its window
 * loses the focus, which moves for a moment after another window closed: it is then opened again, a few times at most. A menu that never
 * stays is said: a click on what is no longer on the page does nothing.
 */
const openFromMenu = (page: Page, name: string, plain = false) => run<string>(page, `(async () => {
  const pause = () => new Promise((r) => setTimeout(r, 400));
  const lineOf = () => [...document.querySelectorAll("[role=menu] [data-line]")].find((x) => x.innerText.startsWith(${JSON.stringify(name)}));
  for (let i = 0; i < 5; i++) {
    if (!document.querySelector("[role=menu]")) document.querySelector(".window-nav-title button[aria-haspopup=menu]").click();
    await pause();
    const line = lineOf();
    line?.dispatchEvent(new MouseEvent("mouseenter"));
    await pause();
    const button = line?.querySelectorAll("button")[${plain ? 0 : 1}];
    if (!button?.isConnected) continue;
    const said = button.innerText.trim();
    button.click();
    return said;
  }
  throw new Error("the line is not on the page (the menu does not stay open)");
})()`, true);

let app: ChildProcess | undefined;
try {
  app = launch();
  await until("the first window", async () => (await pages()).some((p) => p.url.startsWith(HERE)));
  const p = new Wire({ port: PORT, token: readFileSync(path.join(data, "owner.token"), "utf8").trim() });
  await p.opened();
  const create = async (name: string) => {
    p.send({ t: "workspace_create", name });
    await p.until(name, () => p.workspaces.some((w) => w.name === name));
  };
  await create("one");
  const menuOpen = () => pages().then(([w]) => run<boolean>(w!, `!!document.querySelector("[role=menu]")`));
  await until("the only workspace", showing([`?w=${p.workspaces[0]!.id}`]));
  await newWindow();
  await wait(1500);
  check(await showing([`?w=${p.workspaces[0]!.id}`])() && !(await menuOpen()), "with a single workspace, the File menu opens no second window on it", JSON.stringify(await shown()));
  await create("two");
  await create("three");
  const id = (name: string) => `?w=${p.workspaces.find((w) => w.name === name)!.id}`;
  await until("the first workspace", showing([id("one")]));
  check(true, "the address of the window says its workspace");

  await newWindow();
  await until("the list of the other workspaces", menuOpen);
  const offered = await pages().then(([w]) => run<string[]>(w!, `[...document.querySelectorAll("[role=menu] [data-line]")].map((x) => x.innerText.trim()).slice(1)`));
  check(offered.join() === "two,three" && (await showing([id("one")])()), "the File menu asks which other workspace, not the one on screen, and opens nothing yet", JSON.stringify({ offered, shown: await shown() }));
  const [asking] = await pages();
  await run(asking!, `[...document.querySelectorAll("[role=menu] [data-line]")].find((x) => x.innerText.startsWith("three")).querySelector("button").click(); 1`, true);
  await until("the window of the workspace chosen", showing([id("one"), id("three")]));
  check(true, "the workspace chosen opens in its own window");
  await run((await pages()).find((x) => x.url.endsWith(id("three")))!, "window.close(); 1").catch(() => undefined);
  await until("that window to close", showing([id("one")]));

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
  await openFromMenu(one!, "two", true);
  await wait(1500);
  check(await showing([id("one"), id("two")])() && (await run<boolean>(two, "document.hasFocus()")), "a plain click on it brings its window forward too, and changes nothing here", JSON.stringify(await shown()));
  // "one" is the first of the list, and has a window
  await openFromMenu(two, "three", true);
  await until("the second window on the third workspace", showing([id("one"), id("three")]));
  p.send({ t: "workspace_delete", id: p.workspaces.find((w) => w.name === "three")!.id });
  await until("the window of a deleted workspace to take one without a window", showing([id("one"), id("two")]));
  await wait(1000);
  check(await showing([id("one"), id("two")])(), "a window whose workspace is deleted takes one that has no window", JSON.stringify(await shown()));
  p.ws.close();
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
