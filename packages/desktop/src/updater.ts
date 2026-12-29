/**
 * Updates of the desktop app, from the releases published on GitHub.
 * The check is ours (GitHub's releases API + updatecheck.ts); the download and install, when the installation
 * can replace itself, are electron-updater's. Whether to check at all is the daemon's application setting
 * `update.autoCheck` (and `update.prerelease`), read through the daemon the window is open on.
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { app, autoUpdater as squirrel, BrowserWindow, dialog, net, session, shell } from "electron";
import { autoUpdater } from "electron-updater";
import type { Notice } from "./notice.js";
import { createNotices } from "./notice-view.js";
import { quitToInstall } from "./quit-to-install.js";
import { texts } from "./texts.js";
import { type Available, feedRepository, hasLastingSignature, newestRelease, testFeed, updateMode } from "./updatecheck.js";

const TEST_FEED = testFeed(process.env.MAALEM_UPDATE_FEED, isTestBuild());
const EVERY = 6 * 60 * 60 * 1000;

function isTestBuild(): boolean {
  try {
    return JSON.parse(readFileSync(path.join(app.getAppPath(), "package.json"), "utf8")).maalemUpdateTest === true;
  } catch {
    return false;
  }
}

/** Read from the app itself rather than from a flag somebody has to set. */
async function isSigned(): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  try {
    const { stdout, stderr } = await promisify(execFile)("/usr/bin/codesign", ["-d", "-r-", path.resolve(process.execPath, "../../..")]);
    return hasLastingSignature(stdout + stderr);
  } catch {
    return false;
  }
}

const openPage = (url: string) => void (TEST_FEED ? console.log(`[update] page: ${url}`) : shell.openExternal(url));

/** The repository that built this app. None from the sources and in unpacked builds, where electron-builder writes no such file. */
function repository(): string | undefined {
  const file = path.join(process.resourcesPath, "app-update.yml");
  return existsSync(file) ? (feedRepository(readFileSync(file, "utf8")) ?? undefined) : undefined;
}

export const releasesPage = () => `https://github.com/${repository() ?? "sntns/maalem"}/releases`;

/**
 * macOS: `downloadUpdate` ends when Squirrel has the archive, before it has checked its signature. A refusal must be known before the
 * daemon is stopped, otherwise `quitAndInstall` waits for ever.
 */
function squirrelAccepts(): Promise<void> {
  if (process.platform !== "darwin") return Promise.resolve();
  return new Promise((resolve, reject) => {
    squirrel.once("update-downloaded", () => resolve());
    squirrel.once("error", reject);
  });
}

/** Asked each time: the locale is only known once the app is ready. */
const T = () => texts(app.getLocale());

export function setupUpdates(opts: {
  base: () => string | undefined;
  window: () => BrowserWindow | undefined;
  /** False for the window that says why there is no daemon: too small for a notification. */
  canNotify: () => boolean;
  /** The download, on every window: 0 to 1, -1 when it is over. */
  progress: (part: number) => void;
  stopDaemon: () => Promise<void>;
  restartDaemon: () => Promise<void>;
}) {
  const modeOf = async () => {
    const mode = updateMode({ packaged: app.isPackaged && !!repository(), platform: process.platform, appImage: !!process.env.APPIMAGE, signed: await isSigned() });
    return mode === "auto" && failed ? "notify" : mode;
  };
  let busy = false;
  let ready = false; // downloaded: it installs when the app quits, unless the person restarts at once
  let failed = false; // electron-updater ignores a second `quitAndInstall` in the same run
  let offered = ""; // the version already proposed: automatic checks do not nag

  async function prefs(): Promise<{ autoCheck: boolean; prerelease: boolean }> {
    const base = opts.base();
    if (!base) return { autoCheck: true, prerelease: false };
    try {
      const r = await session.defaultSession.fetch(`${base}/api/settings/application`);
      const values = ((await r.json()) as { values?: Record<string, unknown> }).values ?? {};
      return { autoCheck: values["update.autoCheck"] !== false, prerelease: values["update.prerelease"] === true };
    } catch {
      return { autoCheck: true, prerelease: false };
    }
  }

  const notices = createNotices();
  /** A notification in the window in front; the system's box when there is no window of the app's to put it in. */
  const box = async (o: Omit<Notice, "closeLabel"> & { cancelId?: number }): Promise<{ response: number }> => {
    const cancel = o.cancelId ?? o.buttons.length - 1;
    if (TEST_FEED) {
      console.log(`[update] ${o.type}: ${o.message} ${o.detail ?? ""}`);
      return { response: o.type === "error" ? cancel : 0 };
    }
    const w = opts.window();
    if (w && opts.canNotify()) {
      const button = await notices.show(w, { ...o, closeLabel: T().close });
      return { response: button < 0 ? cancel : button };
    }
    const native = { type: o.type, message: o.message, detail: [o.detail, o.notes].filter(Boolean).join("\n\n"), buttons: o.buttons, defaultId: 0, cancelId: cancel };
    return w ? dialog.showMessageBox(w, native) : dialog.showMessageBox(native);
  };

  async function install(a: Available, allowPrerelease: boolean) {
    try {
      autoUpdater.autoDownload = false;
      autoUpdater.allowPrerelease = allowPrerelease;
      // The very release that was offered: left to itself, electron-updater picks one by other rules (the first of the tags' feed).
      autoUpdater.setFeedURL({ provider: "generic", url: `${TEST_FEED ?? "https://github.com"}/${repository()}/releases/download/${a.tag}`, useMultipleRangeRequest: false });
      // macOS would start the new version outside the test's environment, on the person's real data: the test starts it itself.
      if (TEST_FEED && process.platform === "darwin") autoUpdater.autoRunAppAfterInstall = false;
      const w = opts.window();
      if (w && !TEST_FEED && opts.canNotify()) void notices.show(w, { type: "info", message: T().downloading(a.version), buttons: [], progress: 0, closeLabel: T().close });
      autoUpdater.on("download-progress", (p) => {
        opts.progress(p.percent / 100);
        notices.progress(p.percent / 100);
      });
      await autoUpdater.checkForUpdates();
      const [files] = await Promise.all([autoUpdater.downloadUpdate(), squirrelAccepts()]);
      ready = true;
      opts.progress(-1);
      const done = await box({ type: "info", message: T().ready(a.version), detail: T().restartNow, buttons: [T().restart, T().later] });
      if (done.response !== 0) {
        autoUpdater.autoInstallOnAppQuit = true;
        return;
      }
      // an antivirus may have taken it since: electron-updater would quit without a word
      if (process.platform === "win32" && files[0] && !existsSync(files[0])) throw new Error(T().fileGone);
      failed = true; // unless the app ends here
      await quitToInstall({ app, updater: autoUpdater, pages: BrowserWindow.getAllWindows().map((w) => w.webContents), stopDaemon: opts.stopDaemon, restartDaemon: opts.restartDaemon });
    } catch (e) {
      ready = false;
      opts.progress(-1);
      const r = await box({ type: "error", message: T().failed, detail: T().byHand(e instanceof Error ? e.message : String(e)), buttons: [T().openRelease, T().close] });
      if (r.response === 0) openPage(a.url);
    }
  }

  /** `manual`: asked from the menu, so answer even when there is nothing new. */
  async function check(manual: boolean) {
    // a notification still waits for its answer: asked from the menu, it comes to the window in front
    if (busy) {
      const w = opts.window();
      if (manual && w) notices.raise(w);
      return;
    }
    busy = true;
    try {
      const mode = await modeOf();
      if (mode === "off") {
        if (manual) await box({ type: "info", message: T().installedOnly, buttons: [T().ok] });
        return;
      }
      const p = await prefs();
      if (!manual && !p.autoCheck) return;
      const res = await net.fetch(`${TEST_FEED ?? "https://api.github.com"}/repos/${repository()}/releases?per_page=20`, { headers: { accept: "application/vnd.github+json", "user-agent": "maalem-desktop" } });
      if (!res.ok) throw new Error(T().github(res.status));
      const found = newestRelease((await res.json()) as never, app.getVersion(), p.prerelease);
      if (!found) {
        if (manual) await box({ type: "info", message: T().upToDate, detail: T().version(app.getVersion()), buttons: [T().ok] });
        return;
      }
      if (!manual && offered === found.version) return;
      offered = found.version;
      if (mode === "auto") {
        const r = await box({ type: "info", message: T().available(found.version), detail: T().youHave(app.getVersion()), notes: found.notes, buttons: [T().install, T().notes, T().later] });
        if (r.response === 0) await install(found, p.prerelease);
        else if (r.response === 1) openPage(found.url);
      } else {
        const r = await box({ type: "info", message: T().available(found.version), detail: T().cannotSelfUpdate(app.getVersion()), notes: found.notes, buttons: [T().openDownload, T().later] });
        if (r.response === 0) openPage(found.url);
      }
    } catch (e) {
      if (manual) await box({ type: "error", message: T().cannotCheck, detail: e instanceof Error ? e.message : String(e), buttons: [T().ok] });
    } finally {
      busy = false;
    }
  }

  /**
   * The person opened the app again while it quits with an update waiting. The installer has to start it: on Windows it closes whatever
   * runs from the install folder. False when nothing is waiting.
   */
  function installAndReopen(onFailure: () => void): boolean {
    if (!ready) return false;
    autoUpdater.once("error", () => {
      autoUpdater.autoInstallOnAppQuit = false;
      onFailure();
    });
    autoUpdater.quitAndInstall(true, true);
    return true;
  }

  if (app.isPackaged) {
    setTimeout(() => void check(false), TEST_FEED ? 0 : 15_000);
    setInterval(() => void check(false), EVERY).unref();
  }
  return { check, installAndReopen };
}
