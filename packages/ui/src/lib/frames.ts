/**
 * Going from a daemon to another without loading anything again (hosted service). The page one is on stays the *host*; every other
 * daemon visited runs in a frame of its own over it, with its own connection, state and interface, and switching only changes which
 * one is shown. Nothing is shared between them but the browser's storage, so a frame takes its daemon from its address (`?d=`) and
 * never writes which daemon is remembered: the host does.
 */
import { ref } from "vue";

/** What the host may ask of a page, its own or a frame's. */
export interface Page {
  go(workspace: string, session?: string): void;
  setShown(on: boolean): void;
  /** "Back": close what is on top. */
  closeBack(): void;
  /** The app's "New window", which only reaches the host's page (absent: an older interface). */
  newWindow?(): void;
}

export interface Host {
  show(daemon: string, workspace: string, session?: string): void;
  /** Back to the list of daemons: every frame goes. */
  home(): void;
  join(daemon: string, page: Page): void;
  backDepth(daemon: string, depth: number): void;
}

export interface Frame {
  show(on: boolean): void;
  remove(): void;
  search?(): string | undefined;
}

/** More than this and the one seen longest ago is closed: each is a whole interface with its connections. */
export const MAX_FRAMES = 3;

export function createHost(d: { own: () => string | undefined; page: Page; open: (daemon: string, url: string) => Frame; url: (daemon: string, workspace: string) => string; leave: () => void; changed?: (daemon: string | undefined) => void }) {
  const frames = new Map<string, { frame: Frame; page?: Page; depth: number }>(); // oldest seen first
  let shown: string | undefined; // undefined: the host's own page
  const depth = ref(0); // of the frame shown, for the host's "back"

  function display(id: string | undefined) {
    shown = id;
    d.page.setShown(id === undefined);
    for (const [k, f] of frames) {
      f.frame.show(k === id);
      f.page?.setShown(k === id);
    }
    depth.value = (id && frames.get(id)?.depth) || 0;
    d.changed?.(id);
  }

  const host: Host = {
    show(daemon, workspace, session) {
      if (daemon === d.own()) {
        display(undefined);
        return d.page.go(workspace, session);
      }
      const kept = frames.get(daemon);
      if (kept) frames.delete(daemon); // seen now: last in line to be closed
      frames.set(daemon, kept ?? { frame: d.open(daemon, d.url(daemon, workspace)), depth: 0 });
      for (const [k, f] of frames) {
        if (frames.size <= MAX_FRAMES) break;
        if (k !== daemon) (f.frame.remove(), frames.delete(k));
      }
      display(daemon);
      // a frame just made reads where to go from the storage and its address
      if (kept) kept.page?.go(workspace, session);
    },
    home() {
      display(undefined);
      for (const f of frames.values()) f.frame.remove();
      frames.clear();
      d.leave();
    },
    join(daemon, page) {
      const f = frames.get(daemon);
      if (!f) return;
      f.page = page; // again after the frame loaded itself anew (a new interface)
      f.depth = 0;
      page.setShown(daemon === shown);
    },
    backDepth(daemon, n) {
      const f = frames.get(daemon);
      if (f) f.depth = n;
      if (daemon === shown) depth.value = n;
    },
  };
  /** The address of the frame on screen (`?d=…&w=…`), none while the host's own page is. */
  const shownSearch = () => (shown ? frames.get(shown)?.frame.search?.() : undefined);
  return { host, depth, shownSearch, closeBack: () => shown && frames.get(shown)?.page?.closeBack(), newWindow: () => shown && frames.get(shown)?.page?.newWindow?.() };
}

interface HostWindow extends Window {
  __maalemHost?: Host;
}

function frameOf(): { host: Host; daemon: string } | undefined {
  if (typeof window === "undefined" || !window.parent || window.parent === window) return undefined;
  try {
    const host = (window.parent as HostWindow).__maalemHost;
    const daemon = new URLSearchParams(location.search).get("d");
    return host && daemon ? { host, daemon } : undefined;
  } catch {
    return undefined; // somebody else's page around ours
  }
}

/** Set when this page is a frame of another Maalem page. */
export const framed = frameOf();
/** This page is the one on screen (a hidden one must not notify, nor take anything for seen). */
export const shown = ref(true);
/** The host's side, once it has made a frame. */
export let hosting: ReturnType<typeof createHost> | undefined;
export const backHooks = { closeTop: () => {} };
/** Asks which workspace to open in another window (set by `App.vue`). */
export const windowHooks = { ask: () => {} };
let own: Pick<Page, "go"> | undefined;

/** Called once by the store: how to go somewhere in this page. */
export function joinFrames(go: Page["go"]): void {
  own = { go };
  framed?.host.join(framed.daemon, { go, setShown: (on) => (shown.value = on), closeBack: () => backHooks.closeTop(), newWindow: () => windowHooks.ask() });
}

/** Show another daemon without leaving the page. */
export function showDaemon(daemon: string, workspace: string, session: string | undefined, o: { own: () => string | undefined; leave: () => void }): boolean {
  if (framed) return (framed.host.show(daemon, workspace, session), true);
  if (!own || typeof document === "undefined" || !o.own()) return false;
  if (!hosting) {
    hosting = createHost({
      own: o.own,
      page: { go: (w, s) => own!.go(w, s), setShown: (on) => ((shown.value = on), setOwnVisible(on)), closeBack: () => backHooks.closeTop() },
      url: (id, w) => `/?${new URLSearchParams({ d: id, ...(w ? { w } : {}) })}`,
      open: openFrame,
      leave: o.leave,
      // the desktop app remembers what each window shows: the address alone says the host's daemon, so it is asked (`main.ts`),
      // and writing the same address again is what makes it ask
      changed: () => history.replaceState(history.state, "", location.href),
    });
    (window as HostWindow & { __maalemShown?: () => string | undefined }).__maalemShown = () => hosting?.shownSearch();
    (window as HostWindow).__maalemHost = hosting.host;
  }
  hosting.host.show(daemon, workspace, session);
  return true;
}

// hidden, not removed: its layout stays, and so does what the splitters measured. Hidden elements also drop their window-drag areas.
const setOwnVisible = (on: boolean) => {
  const app = document.getElementById("app");
  if (app) app.style.visibility = on ? "" : "hidden";
};

function openFrame(_daemon: string, url: string): Frame {
  const el = document.createElement("iframe");
  el.src = url;
  el.title = "Maalem";
  el.allow = "clipboard-read; clipboard-write; fullscreen";
  el.style.cssText = "position:fixed;left:0;top:0;width:100%;height:var(--app-height,100dvh);border:0;background:var(--background)";
  document.body.append(el);
  return {
    show: (on) => {
      el.style.visibility = on ? "" : "hidden";
      el.style.zIndex = on ? "100" : "0";
      if (on) el.contentWindow?.focus();
    },
    remove: () => el.remove(),
    search: () => {
      try {
        return el.contentWindow?.location.search || undefined;
      } catch {
        return undefined;
      }
    },
  };
}
