/**
 * The desktop app's browser pane, for Claude's pages (artifacts above all): claude.ai refuses to be shown in a frame, so it gets a view
 * of its own at the right of the app's page, in the same window, with its own cookies and nothing of the app's. The rules and the sizes
 * only; the views are in `main.ts`. No Electron here.
 */

/** Its cookies and storage, kept between runs and shared with nothing else of the app. */
export const BROWSER_PARTITION = "persist:claude";

const CLAUDE_HOSTS = ["claude.ai", "claude.site"];
/** Sign-in providers claude.ai opens in a popup: it must share the window's cookies, so it stays in the app. */
const SIGN_IN_HOSTS = ["accounts.google.com", "appleid.apple.com"];

const parsed = (url: string) => (URL.canParse(url) ? new URL(url) : undefined);
const isClaudeHost = (host: string) => CLAUDE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

/** A link of the app that opens in the pane; every other one belongs to the system's browser. */
export function opensInBrowser(url: string): boolean {
  const u = parsed(url);
  return u?.protocol === "https:" && isClaudeHost(u.hostname);
}

/** A new window asked from the pane: stays in the app (Claude, sign-in) or goes to the system's browser. */
export function popupStays(url: string): boolean {
  if (url === "about:blank" || opensInBrowser(url)) return true;
  const u = parsed(url);
  return u?.protocol === "https:" && SIGN_IN_HOSTS.includes(u.hostname);
}

/** Where the pane itself may go: any secure page, since a company's sign-in redirects wherever it wants. */
export const browserMayGo = (url: string) => parsed(url)?.protocol === "https:";

/** A popup has no address bar: its title starts with who the page is from. The pane's bar shows the host alone. */
export function browserTitle(url: string, pageTitle: string): string {
  const u = parsed(url);
  const host = u?.protocol === "https:" ? u.hostname : "";
  return [host, pageTitle].filter(Boolean).join(" — ") || "Maalem";
}

/** Only the copy buttons of Claude's pages: no microphone, camera, notifications, location, nor reading the clipboard. */
export const browserMayUse = (permission: string, requestingUrl: string | undefined) =>
  permission === "clipboard-sanitized-write" && !!requestingUrl && opensInBrowser(requestingUrl);

/** The share of the window's width the pane takes until the person drags its edge. */
export const PANE_RATIO = 0.42;
/** The bar at the top of the pane, and the edge that is dragged at its left. */
const BAR = 40;
const GRIP = 5;

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * Where everything goes in a window of `width` × `height`: the app's page keeps the left (never under the phone layout's 768 px while
 * there is room for it), the pane takes the rest, its page under its bar and right of its edge.
 */
export function paneLayout(width: number, height: number, ratio: number): { app: number; pane: Rect; page: Rect } {
  const most = width - Math.min(768, Math.round(width * 0.6));
  const wide = Math.max(0, Math.min(most, Math.max(320, Math.round(width * ratio))));
  const app = width - wide;
  return { app, pane: { x: app, y: 0, width: wide, height }, page: { x: app + GRIP, y: BAR, width: Math.max(0, wide - GRIP), height: Math.max(0, height - BAR) } };
}

/** The ratio a drag of the edge to `screenX` asks for, in a window whose content starts at `left` and is `width` wide. */
export const draggedRatio = (screenX: number, left: number, width: number) => (width > 0 && Number.isFinite(screenX) ? Math.max(0.1, Math.min(0.9, (left + width - screenX) / width)) : PANE_RATIO);

export type PaneOrder = "back" | "forward" | "reload" | "external" | "close";

/** The pane's own bar and edge: a page of the app's, which says what was asked on its console (it has no other way to the app). */
export function paneChrome(labels: Record<PaneOrder, string>): string {
  const button = (order: PaneOrder, sign: string) => `<button data-order="${order}" title="${labels[order]}" aria-label="${labels[order]}">${sign}</button>`;
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#0a0a0a;color:#a1a1aa;font:13px system-ui;overflow:hidden;user-select:none}
#grip{position:fixed;left:0;top:0;bottom:0;width:${GRIP}px;cursor:col-resize;background:#27272a}
#bar{display:flex;align-items:center;gap:2px;height:${BAR}px;padding:0 6px 0 ${GRIP + 4}px}
#host{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;color:#e4e4e7}
button{all:unset;cursor:pointer;width:28px;height:28px;text-align:center;border-radius:6px;font-size:15px}
button:hover,button:focus-visible{background:#27272a;color:#fafafa}
</style><div id="grip"></div><div id="bar">${button("back", "←")}${button("forward", "→")}${button("reload", "↻")}<span id="host"></span>${button("external", "↗")}${button("close", "✕")}</div><script>
for (const b of document.querySelectorAll("button")) b.onclick = () => console.log(b.dataset.order);
const grip = document.getElementById("grip");
grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId);
grip.onpointermove = (e) => grip.hasPointerCapture(e.pointerId) && console.log("drag " + e.screenX);
</script>`;
}
