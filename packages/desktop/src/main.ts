/**
 * Maalem desktop shell. A thin Electron window: no Node in the page, no preload, all the logic stays in the daemon.
 *
 * Like the phone app, the window shows the hosted service's page (all the person's daemons); the app also runs a daemon on this
 * machine unless told not to (menu, `shell.ts`), and shows that daemon's own page while it is not paired or the service is away.
 *
 *   MAALEM_URL=https://host:4317   open a remote daemon (sign in with your token on its login page)
 *   MAALEM_SERVICE=https://…       another hosted service than the paired one or maalem.dev
 *   (default)                      start the local daemon with Bun, or attach to the one already running
 *   MAALEM_DATA, PORT, MAALEM_BUN  forwarded to / used for the local daemon
 *   MAALEM_DEBUG_PORT=9333         Chromium remote debugging on 127.0.0.1 (DevTools front-ends, scripts)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, dialog, Menu, screen, session, shell, systemPreferences, WebContentsView } from "electron";
import { DAEMON_STDIO, STDIN_CONTROL, stopDaemon } from "./daemon-process.js";
import { actionOf, type Failure, failurePage, NEWER_DATA_EXIT } from "./failure.js";
import { BROWSER_PARTITION, browserMayGo, browserMayUse, browserTitle, draggedRatio, opensInBrowser, PANE_RATIO, paneChrome, paneLayout, popupStays, type PaneOrder } from "./browser.js";
import { BrowserSignIn, endPage, signInAsked } from "./sign-in.js";
import { releasesPage, setupUpdates } from "./updater.js";
import { windowLook } from "./window-look.js";
import { texts } from "./texts.js";
import { besideWindow, DEFAULT_SIZE, placeWindow, readWindows, searchOf, windowShowing, writeWindows, type SavedWindow } from "./windows.js";
import { DEFAULT_SERVICE, mayUse, pairedService, readShellConfig, staysInApp, viewFor, writeShellConfig, type View } from "./shell.js";

const dataDir = process.env.MAALEM_DATA ?? path.join(os.homedir(), ".maalem");
// Packaged app: electron-builder puts the bundled daemon, the UI and a Bun binary in resources/ (see scripts/stage-desktop.ts).
// From the repository: the daemon runs from its sources.
const daemonEntry = app.isPackaged ? path.join(process.resourcesPath, "daemon", "daemon.js") : path.resolve(__dirname, "../../daemon/src/main.ts");
const bundledUi = app.isPackaged ? path.join(process.resourcesPath, "ui") : undefined;

if (process.env.MAALEM_DEBUG_PORT) app.commandLine.appendSwitch("remote-debugging-port", process.env.MAALEM_DEBUG_PORT);
// Refused: the app already runs (perhaps it is quitting) and has been told that it is wanted.
const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();

let daemon: ChildProcess | undefined;
let stopping = false; // we asked the daemon to stop: its exit is expected
let quitting = false;
let wantedAgain = false; // opened again while it quits
/** The app's own windows, the last used last. */
let pages: BrowserWindow[] = [];
/** The page that says why there is no daemon; it takes the place of all of them. */
let failing: BrowserWindow | undefined;
const front = () => failing ?? pages.at(-1);
/** The pane of Claude's pages in a window that has one open (`browser.ts`): its bar, and the page under it. */
interface Pane { bar: WebContentsView; web: WebContentsView; ratio: number }
const panes = new Map<BrowserWindow, Pane>();
/** What a window shows when it is not what its address says: the page of another daemon, in a frame over it (`lib/frames.ts`). */
const covered = new WeakMap<BrowserWindow, string>();
/** The page every window is on, and this machine's daemon (undefined when the app runs none). */
let appBase: string | undefined;
let localUrl: string | undefined;
const remoteUrl = process.env.MAALEM_URL?.replace(/\/+$/, "");
let shellConfig = readShellConfig(dataDir);
const serviceUrl = () => (process.env.MAALEM_SERVICE ?? pairedService(dataDir) ?? DEFAULT_SERVICE).replace(/\/+$/, "");
const answers = (url: string) => fetch(url, { signal: AbortSignal.timeout(4000) }).then(() => true, () => false);
let updates: ReturnType<typeof setupUpdates> | undefined;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

/** 200 or 401 on /api/config = something Maalem-shaped answers there. */
async function isMaalem(base: string): Promise<boolean> {
  try {
    const r = await fetch(`${base}/api/config`, { signal: AbortSignal.timeout(1500) });
    return r.status === 200 || r.status === 401;
  } catch {
    return false;
  }
}

function findBun(): string {
  const candidates = [process.env.MAALEM_BUN, path.join(process.resourcesPath ?? "", process.platform === "win32" ? "bun.exe" : "bun"), "/opt/homebrew/bin/bun", "/usr/local/bin/bun", path.join(os.homedir(), ".bun/bin/bun")];
  for (const c of candidates) if (c && existsSync(c)) return c;
  throw new Error("Bun not found. Install it (https://bun.sh) or set MAALEM_BUN to its path.");
}

/** A packaged app launched from the Dock/Finder gets a minimal PATH: add the usual places of `node` (the Claude adapter needs it), git, gh. */
function withToolPaths(current = ""): string {
  if (process.platform === "win32") return current;
  const extra = ["/opt/homebrew/bin", "/usr/local/bin", path.join(os.homedir(), ".bun/bin"), path.join(os.homedir(), ".local/bin")];
  return [...current.split(":").filter(Boolean), ...extra.filter((e) => !current.split(":").includes(e))].join(":");
}

class StartError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.kind === "start" ? failure.reason : failure.kind);
  }
}

/** Takes the place of the app's windows when there is no daemon to show. */
function showFailure(failure: Failure) {
  saveWindows(); // "Try again" brings them back
  const before = BrowserWindow.getAllWindows();
  const w = new BrowserWindow({ width: 520, height: 270, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false, title: "Maalem", backgroundColor: "#0a0a0a", webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false } });
  failing = w; // the updates' own boxes belong to it
  w.on("closed", () => { if (failing === w) failing = undefined; });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e, url) => {
    e.preventDefault();
    const action = actionOf(url);
    if (action === "update") void updates?.check(true);
    else if (action === "retry") relaunch();
    if (action === "retry" || action === "quit") app.quit();
  });
  void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(failurePage(failure, app.getLocale()))}`);
  // their pages have lost their daemon; `destroy`: one that holds back its closing would stay in front of the reason
  for (const b of before) b.destroy();
}

/** Local daemon: reuse the one on the wanted port, else start our own (and stop it on quit). */
async function localBase(wanted = Number(process.env.PORT ?? 4317)): Promise<string> {
  if (await isMaalem(`http://127.0.0.1:${wanted}`)) return `http://127.0.0.1:${wanted}`;
  const port = (await new Promise<boolean>((r) => net.connect(wanted, "127.0.0.1").once("connect", () => r(true)).once("error", () => r(false)))) ? await freePort() : wanted;
  if (!existsSync(daemonEntry)) throw new Error(`Daemon sources not found at ${daemonEntry}`);
  stopping = false;
  daemon = spawn(findBun(), [daemonEntry, STDIN_CONTROL], { env: { ...process.env, PORT: String(port), MAALEM_DATA: dataDir, MAALEM_VERSION: app.getVersion(), ...(bundledUi ? { MAALEM_UI: bundledUi } : {}), PATH: withToolPaths(process.env.PATH) }, stdio: [...DAEMON_STDIO] });
  // no process at all (Bun missing or not executable): there will be no exit either
  let failure = "";
  let code: number | null = null;
  daemon.once("error", (e) => {
    failure = e.message;
    if (daemon?.pid === undefined) daemon = undefined;
  });
  daemon.once("exit", (c) => {
    daemon = undefined;
    code = c;
    if (!stopping && !quitting && front()) showFailure({ kind: "stopped", code: c });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (!daemon) throw new StartError(code === NEWER_DATA_EXIT ? { kind: "newer-data", version: app.getVersion() } : { kind: "start", reason: failure || `exit code ${code}` });
    if (await isMaalem(base)) return base;
    await sleep(150);
  }
  throw new Error("The daemon did not start in time.");
}

/** Stops the daemon if this app started it (one we attached to belongs to someone else) and waits until it is gone. */
async function stopLocalDaemon(): Promise<void> {
  if (!daemon) return;
  stopping = true;
  if ((await stopDaemon(daemon)) === "killed") console.error("maalem: the daemon did not stop cleanly; its sessions may not come back by themselves");
}

/** After a stop that led nowhere (an update that failed to install): the open windows find their daemon again on the same port. */
async function restartLocalDaemon(): Promise<void> {
  if (daemon || !stopping || !localUrl || quitting) return;
  const base = await localBase(Number(new URL(localUrl).port));
  await signInLocally(base);
  if (base === localUrl) return;
  const onIt = appBase === localUrl;
  const open = pages.map((w) => ({ w, search: searchOf(urlOf(w), origin()) ?? "" }));
  localUrl = base;
  if (!onIt) return;
  appBase = base;
  for (const { w, search } of open) load(w, search);
}

/** The page to open the window on: the service's when that is what is asked for and it answers, else this machine's. */
async function pageFor(view: View): Promise<string> {
  if (remoteUrl) return remoteUrl;
  const service = serviceUrl();
  if (view === "local" && localUrl) return localUrl;
  if (await answers(service)) return service;
  if (localUrl) return localUrl;
  throw new Error(`${service} does not answer: check the connection, or run a daemon on this machine (menu).`);
}

/** The person picks the other page in the menu. The window in front goes there; the others were on workspaces of the first one. */
async function show(view: View) {
  shellConfig = { ...shellConfig, view };
  writeShellConfig(dataDir, shellConfig);
  try {
    const base = await pageFor(view);
    if (base !== appBase || failing) {
      saveWindows();
      appBase = base;
      const reason = failing, w = pages.at(-1);
      failing = undefined;
      for (const other of pages.slice(0, -1)) other.close();
      if (w) load(w, "");
      else await openWindow("");
      reason?.destroy();
    }
  } catch (e) {
    console.error("maalem:", e);
  }
  menu();
}

/** Turning the daemon on or off starts the app over: it stops (or starts) with it. */
async function setDaemon(run: boolean) {
  if (!run && daemon) {
    const t = texts(app.getLocale());
    const { response } = await dialog.showMessageBox({ type: "warning", message: t.stopDaemon, detail: t.stopDaemonDetail, buttons: [t.stop, t.later], defaultId: 1, cancelId: 1 });
    if (response !== 0) return menu(); // the box was ticked off by the click: put it back
  }
  writeShellConfig(dataDir, { ...shellConfig, daemon: run });
  relaunch();
  app.quit();
}

/** The owner's token (written by the daemon at first start) becomes the session cookie: no token in a URL. */
async function signInLocally(base: string) {
  const file = path.join(dataDir, "owner.token");
  if (!existsSync(file)) return; // rotated or revoked: the login page will ask for a token
  await session.defaultSession.cookies.set({ url: base, name: `maalem_token_${new URL(base).port}`, value: readFileSync(file, "utf8").trim(), httpOnly: true, sameSite: "strict", expirationDate: Date.now() / 1000 + 30 * 86400 });
}

/** Asked once per page: the interface it serves decides how the windows look. */
let look: { base: string; options: Electron.BrowserWindowConstructorOptions; /** With the system's title bar. */ plain: Electron.BrowserWindowConstructorOptions } | undefined;
async function lookOf(base: string): Promise<Electron.BrowserWindowConstructorOptions> {
  if (look?.base !== base) {
    // with the windows' cookies: the service gives the interface only to who is signed in
    const html = await session.defaultSession.fetch(base, { signal: AbortSignal.timeout(3000) }).then((r) => r.text(), () => "");
    const plain = { ...DEFAULT_SIZE, title: "Maalem", backgroundColor: "#0a0a0a", webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } };
    look = { base, plain, options: { ...plain, ...windowLook(process.platform, html) } };
  }
  return look.options;
}

const origin = () => (appBase ? new URL(appBase).origin : ""); // a restarted daemon may have moved to another port
/** What each window was last seen showing: its page's address is empty until it has loaded. */
const shown = new WeakMap<BrowserWindow, string>();
const urlOf = (w: BrowserWindow) => {
  const url = w.webContents.getURL();
  return searchOf(url, origin()) === undefined ? (shown.get(w) ?? "") : url;
};
function load(w: BrowserWindow, search: string) {
  shown.set(w, `${appBase}/${search}`);
  void w.loadURL(`${appBase}/${search}`);
}
/** The app's own pages: the one the windows are on, this machine's daemon and the service. */
const ownOrigins = () => [appBase, localUrl, remoteUrl ? undefined : serviceUrl()].filter((u): u is string => !!u).map((u) => new URL(u).origin);
/** Main display first. */
const areas = () => {
  const main = screen.getPrimaryDisplay();
  return [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)].map((d) => d.workArea);
};

const windowsFile = () => path.join(app.getPath("userData"), "windows.json");
/** What the windows are on: the same address, or the same data for this machine's daemon (its port can change). */
const windowsOf = () => (appBase && appBase !== localUrl ? appBase : `local:${dataDir}`);
let saving: ReturnType<typeof setTimeout> | undefined;
/** Written down for the next start. Not when the last one has closed: that is how the app is quit, and it comes back then. */
function saveWindows() {
  clearTimeout(saving);
  const list = pages.filter((w) => !w.isDestroyed());
  if (!list.length) return;
  try {
    writeFileSync(windowsFile(), writeWindows(windowsOf(), list.map((w) => ({ search: covered.get(w) ?? searchOf(urlOf(w), origin()) ?? "", bounds: w.getNormalBounds(), maximized: w.isMaximized(), fullScreen: w.isFullScreen(), ...paneOf(w) }))));
  } catch (e) {
    console.warn("maalem: the windows could not be remembered:", e);
  }
}
/** A moment later: a window is moved by many small steps, and an app that quits closes its windows one after the other. */
function saveSoon() {
  clearTimeout(saving);
  saving = setTimeout(saveWindows, 1000);
}

/** Opens a window of the app on what `search` says, where it was (`saved`) or beside the one in front. */
async function openWindow(search: string, saved?: SavedWindow): Promise<void> {
  const base = appBase;
  if (!base || failing) return console.warn(`maalem: no window opened for "${search}": ${failing ? "the daemon went away" : "no daemon yet"}`);
  const options = await lookOf(base);
  if (failing) return console.warn(`maalem: no window opened for "${search}": the daemon went away meanwhile`);
  const url = `${base}/${search}`;
  // asked twice before the first one was there
  const there = windowShowing(pages.map((w) => ({ window: w, url: urlOf(w) })), url, origin());
  if (there) return bringForward(there);
  const beside = front();
  const bounds = saved ? placeWindow(saved.bounds, areas()) : beside ? besideWindow(beside.getNormalBounds(), areas()) : {};
  const w = new BrowserWindow({ ...options, ...bounds, ...(saved?.fullScreen ? { fullscreen: true } : {}) });
  // macOS's Stage Manager moves a new window away from its strip, even one that was put there: said again, it is obeyed
  if (saved && !saved.fullScreen) w.setBounds(bounds);
  if (saved?.maximized && !saved.fullScreen) w.maximize();
  pages.push(w);
  w.on("focus", () => {
    pages = [...pages.filter((x) => x !== w), w];
    saveSoon();
  });
  w.on("closed", () => {
    pages = pages.filter((x) => x !== w);
    dropPane(w);
    saveSoon();
  });
  for (const e of ["resize", "enter-full-screen", "leave-full-screen"] as const) w.on(e as "resize", () => fitPane(w));
  // a page loaded again has the whole width until told otherwise
  w.webContents.on("did-finish-load", () => fitPane(w));
  for (const e of ["move", "resize", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"] as const) w.on(e as "move", saveSoon);
  // the workspace of a window is in its page's address, which the page changes by itself
  w.webContents.on("did-navigate-in-page", (_e, at, isMainFrame) => {
    if (isMainFrame && searchOf(at, origin()) !== undefined) shown.set(w, at);
    // a frame of another daemon may now cover the page, whose address does not change
    w.webContents.executeJavaScript("window.__maalemShown?.() ?? null").then(
      (search: unknown) => {
        const other = typeof search === "string" ? searchOf(`${origin()}/${search}`, origin()) : undefined;
        if (other) covered.set(w, other);
        else covered.delete(w);
        saveSoon();
      },
      () => saveSoon(),
    );
  });
  // Windows logs off or shuts down without `will-quit`: ask at least, the system decides how long the daemon has
  w.on("session-end", () => void (stopping || stopLocalDaemon()));
  load(w, search);
  if (saved?.browser) openPane(w, saved.browser, saved.ratio);
}

/** Windows that wait for the sign-in, with the page they asked for. */
const waiting = new Map<Electron.WebContents, string>();
/** Signing in in the window itself: what remains for a service that does not know the other way, or without a browser. */
const signingInHere = new Set<Electron.WebContents>();
const signIn = new BrowserSignIn({
  fetch: (url, init) => session.defaultSession.fetch(url, init),
  open: (url) => shell.openExternal(url),
  page: (ok) => {
    const t = texts(app.getLocale());
    return endPage(ok ? t.signedIn : t.notSignedIn, ok ? t.signedInDetail : t.notSignedInDetail);
  },
  signedIn: (service) => {
    for (const [wc, back] of waiting) if (!wc.isDestroyed() && back !== "/") void wc.loadURL(`${service}${back}`);
    waiting.clear();
    // the person is in the browser: this is what they wait for
    if (process.platform === "darwin") app.focus({ steal: true });
    bringForward(front());
    afterSignIn(service);
  },
});

/** A window on its way to GitHub's sign-in: the system's browser does it. True when the window stays where it is. */
function signInOutside(wc: Electron.WebContents, url: string): boolean {
  const asked = signInAsked(url, ownOrigins());
  if (!asked) return false;
  waiting.set(wc, asked.back);
  wc.once("destroyed", () => waiting.delete(wc));
  void signIn.begin(asked.service).then((outside) => {
    if (outside || wc.isDestroyed()) return;
    waiting.delete(wc);
    signingInHere.add(wc);
    void wc.loadURL(url);
  });
  return true;
}

/** The windows share the session: all of them were signed out. They were also made for the sign-in page, which has the system's title bar. */
function afterSignIn(service: string) {
  if (!appBase || origin() !== service || failing) return;
  void renewWindows().catch((e: unknown) => console.error("maalem: the windows could not be renewed after the sign-in:", e));
}
async function renewWindows() {
  const before = look?.options.titleBarStyle;
  look = undefined;
  if ((await lookOf(appBase!)).titleBarStyle === before) return pages.forEach((w) => load(w, searchOf(urlOf(w), origin()) ?? ""));
  // a window cannot change its title bar: others take their place
  saveWindows();
  const old = pages;
  pages = [];
  await openWindows();
  for (const w of old) w.destroy();
}

/** For the callers that do not wait: a window that could not open is said, not lost. */
const openAsked = (search: string) => void openWindow(search).catch((e: unknown) => console.error(`maalem: the window for "${search}" could not open:`, e));

function bringForward(w: BrowserWindow | undefined) {
  if (w?.isMinimized()) w.restore();
  w?.show();
  w?.focus();
}

const popupOptions = (): Electron.BrowserWindowConstructorOptions => ({ width: 520, height: 700, title: "Maalem", webPreferences: { partition: BROWSER_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true } });

/** Claude's pages, at the right of the window's own page. */
function openPane(w: BrowserWindow, url: string, ratio = PANE_RATIO) {
  let pane = panes.get(w);
  if (!pane) {
    const t = texts(app.getLocale());
    const bar = new WebContentsView({ webPreferences: { partition: "maalem-pane-bar", contextIsolation: true, nodeIntegration: false, sandbox: true } });
    const web = new WebContentsView({ webPreferences: popupOptions().webPreferences! });
    web.setBackgroundColor("#ffffff");
    const made: Pane = { bar, web, ratio };
    pane = made;
    panes.set(w, made);
    w.contentView.addChildView(bar);
    w.contentView.addChildView(web);
    bar.webContents.on("console-message", (e) => orderPane(w, made, e.message));
    bar.webContents.on("did-finish-load", () => sayHost(made));
    void bar.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(paneChrome({ back: t.back, forward: t.forward, reload: t.reload, external: t.openInBrowser, close: t.closePane }))}`);
    // its own entries of the menu are there while it has the keyboard
    web.webContents.on("focus", menu);
    web.webContents.on("blur", menu);
    fitPane(w);
  }
  void pane.web.webContents.loadURL(url).catch((e: unknown) => console.warn("maalem: the page could not load:", e instanceof Error ? e.name : "error"));
  saveSoon();
}

/** The pane beside the page, which is told it is that much narrower: a window's own page cannot be given other bounds. */
function fitPane(w: BrowserWindow) {
  const pane = panes.get(w);
  if (!pane || w.isDestroyed()) return;
  const [width = 0, height = 0] = w.getContentSize();
  const at = paneLayout(width, height, pane.ratio);
  pane.bar.setBounds(at.pane);
  pane.web.setBounds(at.page);
  w.webContents.enableDeviceEmulation({ screenPosition: "desktop", screenSize: { width: 0, height: 0 }, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: { width: at.app, height }, scale: 1 });
}

function dropPane(w: BrowserWindow) {
  const pane = panes.get(w);
  if (!pane) return;
  panes.delete(w);
  if (!w.isDestroyed()) {
    w.contentView.removeChildView(pane.web);
    w.contentView.removeChildView(pane.bar);
    w.webContents.disableDeviceEmulation();
    w.webContents.focus();
  }
  // gone already when the window took them with it
  pane.web.webContents?.close();
  pane.bar.webContents?.close();
}

function orderPane(w: BrowserWindow, pane: Pane, order: string) {
  if (order.startsWith("drag ")) {
    const { x, width } = w.getContentBounds();
    pane.ratio = draggedRatio(Number(order.slice(5)), x, width);
    fitPane(w);
    return saveSoon();
  }
  const page = pane.web.webContents;
  switch (order as PaneOrder) {
    case "back": return page.navigationHistory.goBack();
    case "forward": return page.navigationHistory.goForward();
    case "reload": return page.reload();
    case "external": return void (browserMayGo(page.getURL()) && shell.openExternal(page.getURL()));
    case "close":
      dropPane(w);
      menu();
      return saveSoon();
  }
}

/** No address bar: the pane's bar says whose page it is. */
function sayHost(pane: Pane) {
  const url = pane.web.webContents.getURL();
  const host = browserMayGo(url) ? new URL(url).hostname : "";
  pane.bar.webContents.executeJavaScript(`document.getElementById("host").textContent = ${JSON.stringify(host)}`).catch(() => {});
}

/** What is remembered of a window's pane: only a page of Claude's, never one of a sign-in on the way. */
function paneOf(w: BrowserWindow): { browser?: string; ratio?: number } {
  const pane = panes.get(w);
  const url = pane?.web.webContents.getURL() ?? "";
  return pane && opensInBrowser(url) ? { browser: url, ratio: pane.ratio } : {};
}

/** The rules of the pane and of the popups it opens. */
function hardenBrowser(wc: Electron.WebContents) {
  wc.setWindowOpenHandler(({ url }) => {
    if (popupStays(url)) return { action: "allow", overrideBrowserWindowOptions: popupOptions() };
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    if (!browserMayGo(url)) e.preventDefault();
  });
  // no address bar: the pane's bar, or a popup's title, says whose page it is
  const retitle = () => {
    const pane = [...panes.values()].find((p) => p.web.webContents === wc);
    if (!pane) return BrowserWindow.fromWebContents(wc)?.setTitle(browserTitle(wc.getURL(), wc.getTitle()));
    sayHost(pane);
    saveSoon();
  };
  wc.on("page-title-updated", (e) => {
    e.preventDefault();
    retitle();
  });
  wc.on("did-navigate", retitle);
  wc.on("did-navigate-in-page", retitle);
}

/**
 * Links leave the app (system browser, or the pane for Claude's pages); a window never leaves the app's pages, except to sign in. Same rules for every window of the app: its own
 * pages may open one (one per workspace: the one already on it comes forward instead), anything else goes to the system browser.
 */
function harden(wc: Electron.WebContents) {
  wc.setWindowOpenHandler(({ url }) => {
    const search = searchOf(url, origin());
    if (search !== undefined) {
      openAsked(search);
      return { action: "deny" };
    }
    const from = BrowserWindow.fromWebContents(wc) ?? front();
    if (opensInBrowser(url) && from) {
      openPane(from, url);
      return { action: "deny" };
    }
    if (URL.canParse(url) && ownOrigins().includes(new URL(url).origin)) return { action: "allow", overrideBrowserWindowOptions: look?.plain }; // not the interface (pairing a daemon): it makes no room for the buttons
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  // the service sends there by itself who opens a page of its own signed out (`/pair`)
  wc.on("will-redirect", (e) => {
    if (!e.isMainFrame || !signInOutside(wc, e.url)) return;
    e.preventDefault();
    if (!wc.getURL()) void wc.loadURL(new URL(e.url).origin); // a new window would stay blank
  });
  wc.on("did-navigate", (_e, url) => {
    // (a page under `/auth/` says what went wrong: it stays)
    if (signingInHere.has(wc) && url.startsWith(`${origin()}/`) && !url.startsWith(`${origin()}/auth/`)) {
      signingInHere.delete(wc);
      afterSignIn(origin());
    }
  });
  wc.on("will-navigate", (e, url) => {
    if (signInOutside(wc, url)) return e.preventDefault();
    if (!staysInApp(wc.getURL(), url, ownOrigins())) {
      e.preventDefault();
      const from = BrowserWindow.fromWebContents(wc) ?? front();
      if (opensInBrowser(url) && from) return openPane(from, url);
      if (/^https?:/.test(url) && !actionOf(url)) void shell.openExternal(url); // an order of `showFailure`'s page is not a page to open
    }
  });
}

/** The windows of the last run, or one. The last used comes last, on top. */
async function openWindows() {
  let saved: SavedWindow[] = [];
  try {
    saved = readWindows(readFileSync(windowsFile(), "utf8"), windowsOf());
  } catch {
    // the first start
  }
  for (const w of saved) await openWindow(w.search, w);
  if (!pages.length) await openWindow("");
}

/**
 * A new window is for another workspace than the one on screen: the page in front asks which one, and nothing opens before that. With
 * no window left, or a page from before this existed, one simply opens.
 */
function askNewWindow() {
  if (failing) return bringForward(failing);
  const w = pages.at(-1);
  if (!w) return openAsked("");
  bringForward(w);
  w.webContents.executeJavaScript(`!window.dispatchEvent(new Event("maalem-new-window", { cancelable: true }))`).then(
    (taken: boolean) => taken || openAsked(""),
    (e: unknown) => console.error("maalem: the page could not ask for a new window:", e),
  );
}

function menu() {
  const t = texts(app.getLocale());
  // the local page or the service's; a window opened on a remote daemon has neither choice
  const view = appBase && appBase === localUrl ? "local" : "hosted";
  const where: Electron.MenuItemConstructorOptions[] = remoteUrl ? [] : [
    { label: t.allMachines, type: "radio", checked: view === "hosted", click: () => void show("hosted") },
    { label: t.thisMachine, type: "radio", checked: view === "local", enabled: !!localUrl, click: () => void show("local") },
    { type: "separator" },
    { label: t.runDaemon, type: "checkbox", checked: shellConfig.daemon, click: (item) => void setDaemon(item.checked) },
    { type: "separator" },
  ];
  const focused = [...panes].find(([, p]) => p.web.webContents.isFocused());
  const inPane: Electron.MenuItemConstructorOptions[] = !focused ? [] : ([["back", "CmdOrCtrl+["], ["forward", "CmdOrCtrl+]"], ["external", undefined], ["close", undefined]] as const).map(([order, accelerator]) => ({
    label: { back: t.back, forward: t.forward, external: t.openInBrowser, close: t.closePane }[order],
    ...(accelerator ? { accelerator } : {}),
    click: () => orderPane(focused[0], focused[1], order),
  }));
  if (inPane.length) inPane.push({ type: "separator" });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
      { label: t.file, submenu: [{ label: t.newWindow, accelerator: "CmdOrCtrl+Shift+N", click: askNewWindow }, { type: "separator" }, { role: process.platform === "darwin" ? "close" : "quit" }] },
      { role: "editMenu" },
      { label: t.view, submenu: [...inPane, ...where, { role: "reload" }, { role: "forceReload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
      { role: "windowMenu" },
      { label: t.help, submenu: [{ label: t.checkForUpdates, click: () => void updates?.check(true) }, { label: t.releaseNotes, click: () => void shell.openExternal(releasesPage()) }] },
    ]),
  );
}

app.whenReady().then(async () => {
  // "ready" still comes after that quit on Linux: a daemon started here would outlive this process, and nothing would ever stop it
  if (!firstInstance) return;
  // before any window, whichever way it comes: the menu opens one too after a start that failed
  const browserSession = session.fromPartition(BROWSER_PARTITION);
  app.on("web-contents-created", (_e, wc) => wc.getType() === "window" && (wc.session === browserSession ? hardenBrowser : harden)(wc));
  browserSession.setPermissionRequestHandler((_wc, permission, cb, details) => cb(browserMayUse(permission, details.requestingUrl)));
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    if (!mayUse(permission, details, ownOrigins())) return cb(false);
    // macOS asks the person itself, once
    if (permission !== "media" || process.platform !== "darwin") return cb(true);
    systemPreferences.askForMediaAccess("microphone").then(cb, () => cb(false));
  });
  menu();
  try {
    if (!remoteUrl && shellConfig.daemon) {
      localUrl = await localBase();
      await signInLocally(localUrl);
    }
    appBase = await pageFor(viewFor(shellConfig, !!pairedService(dataDir)));
    await openWindows();
    menu();
  } catch (e) {
    console.error("maalem: startup failed:", e);
    showFailure(e instanceof StartError ? e.failure : { kind: "start", reason: e instanceof Error ? e.message : String(e) });
  }
  // also without a daemon: a new version may be what is missing
  updates = setupUpdates({ base: () => localUrl ?? remoteUrl, window: front, canNotify: () => !failing, progress: (part) => pages.forEach((w) => w.setProgressBar(part)), stopDaemon: stopLocalDaemon, restartDaemon: restartLocalDaemon });
});
/** Starts the app over once this process has ended. */
function relaunch() {
  const image = process.env.APPIMAGE;
  if (!image) return app.relaunch();
  // `app.relaunch` would start the program inside the AppImage's mount, which goes away with this process, and Electron's helper may not mount again
  app.once("quit", () => {
    app.releaseSingleInstanceLock();
    spawn(image, process.argv.slice(1), { detached: true, stdio: "ignore" }).unref();
  });
}

app.on("second-instance", () => {
  wantedAgain = quitting;
  bringForward(front());
});
// macOS: the Dock, Finder and `open` come here instead, whether or not the app is quitting
app.on("activate", () => (wantedAgain = quitting));
app.on("window-all-closed", () => app.quit());
// before the windows close one after the other
app.on("before-quit", saveWindows);
// Quitting waits for our daemon: it has to suspend its sessions, and the next start must not find it still answering.
app.on("will-quit", (e) => {
  quitting = true;
  if (!daemon) return;
  e.preventDefault();
  const startOver = () => {
    relaunch();
    app.quit();
  };
  void stopLocalDaemon().finally(() => {
    // opened again meanwhile, with no window left to show
    if (!wantedAgain) app.quit();
    else if (!updates?.installAndReopen(startOver)) startOver();
  });
});
