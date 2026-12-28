import { ref } from "vue";
import { framed } from "@/lib/frames";
import { inDesktopApp } from "@/lib/titlebar";

/*
 * One window per workspace. Each page holds a web lock named after the workspace it shows for as long as it lives, so the others know
 * which workspaces have a window (a closed or crashed page lets go by itself); it needs a secure address, and says nothing otherwise.
 */

const PREFIX = "maalem-window/";
/** `daemon`: the one chosen through the hosted service, whose pages all share one origin. */
export const windowKey = (workspace: string, daemon?: string) => `${daemon ?? ""}/${workspace}`;
const me = Math.random().toString(36).slice(2);
const lockName = (key: string) => `${PREFIX}${me}/${key}`;

/** The workspaces (`windowKey`) that the windows other than `self` show, from the names of the locks held. */
export function windowsIn(locks: { name?: string }[], self = me): Set<string> {
  return new Set(locks.flatMap(({ name }) => {
    const [, page, key] = /^maalem-window\/([^/]+)\/(.*)$/.exec(name ?? "") ?? [];
    return key && page !== self ? [key] : [];
  }));
}

/** The workspaces open in another window, as of the last `lookForWindows`. */
export const otherWindows = ref<ReadonlySet<string>>(new Set());
export async function lookForWindows(locks = navigator.locks as LockManager | undefined): Promise<void> {
  if (!locks) return;
  otherWindows.value = windowsIn((await locks.query()).held ?? []);
}

/** The window itself: a page shown in a frame of it (another daemon's) speaks for it while it is on screen. */
const top = () => (framed ? window.top! : window);

/** The window's address says what it shows: the desktop app reads it to find a workspace's window and to open it again. */
export function addressWindow(workspace: string, daemon?: string, win: Pick<Window, "location" | "history"> = top()): void {
  const url = new URL(win.location.href);
  url.searchParams.set("w", workspace);
  if (daemon) url.searchParams.set("d", daemon);
  else url.searchParams.delete("d");
  if (url.href !== win.location.href) win.history.replaceState(win.history.state, "", url.href);
}

let letGo: (() => void) | undefined;
/** This page is no longer the one on screen: the window belongs to the page that covers it, which names it. */
export function leaveWindow(): void {
  letGo?.();
  letGo = undefined;
}
/** This window now shows that workspace: told to the others, and written where `openWindow` looks for it. */
export function announceWindow(key: string | undefined): void {
  leaveWindow();
  top().name = inDesktopApp || !key ? "" : targetName(key);
  if (!key || !navigator.locks) return;
  const held = new Promise<void>((done) => (letGo = done));
  void navigator.locks.request(lockName(key), () => held).catch(() => {});
}
const targetName = (key: string) => `maalem ${key}`;

/** The windows this page opened: with the one that opened it, the only ones a browser lets it bring forward. */
const opened = new Set<Window>();
/** One of `windows` shows that workspace now (it renames itself when it changes workspace). */
export function reachable(key: string, windows: Iterable<Window | null>): boolean {
  for (const w of windows) {
    try {
      if (w && !w.closed && w.name === targetName(key)) return true;
    } catch {
      // it went to another site
    }
  }
  return false;
}
/** Brings forward the window that shows a workspace. False: it has none, or one that this page cannot bring forward (a browser's, opened apart). */
export function showWindow(workspace: string, daemon?: string): boolean {
  const key = windowKey(workspace, daemon);
  if (inDesktopApp ? !otherWindows.value.has(key) : !reachable(key, [top().opener as Window | null, ...opened])) return false;
  return openWindow(workspace, daemon);
}

export function windowUrl(origin: string, workspace: string, daemon?: string): string {
  const q = new URLSearchParams({ w: workspace, ...(daemon ? { d: daemon } : {}) });
  return `${origin}/?${q}`;
}

/**
 * Shows a workspace in its own window: the one it has comes forward, else a new one opens. The desktop app decides that itself; a
 * browser finds the window by its name, which only works between windows opened from one another. False: the browser refused.
 */
export function openWindow(workspace: string, daemon?: string): boolean {
  const url = windowUrl(location.origin, workspace, daemon);
  if (inDesktopApp) {
    window.open(url, "_blank"); // null even when it worked: the app opens the window itself
    return true;
  }
  const w = window.open("", targetName(windowKey(workspace, daemon)));
  if (!w) return false;
  let blank = true;
  try {
    blank = w.location.href === "about:blank";
  } catch {
    // it went to another site: take it back
  }
  opened.add(w);
  if (blank) w.location.href = url;
  w.focus();
  return true;
}
