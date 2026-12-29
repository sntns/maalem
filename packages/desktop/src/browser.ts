/**
 * The desktop app's browser window, for Claude's pages (artifacts above all): claude.ai refuses to be shown in a frame, so it gets a
 * window of its own, with its own cookies and nothing of the app's. The rules only; the window is in `main.ts`. No Electron here.
 */

/** Its cookies and storage, kept between runs and shared with nothing else of the app. */
export const BROWSER_PARTITION = "persist:claude";

const CLAUDE_HOSTS = ["claude.ai", "claude.site"];
/** Sign-in providers claude.ai opens in a popup: it must share the window's cookies, so it stays in the app. */
const SIGN_IN_HOSTS = ["accounts.google.com", "appleid.apple.com"];

const parsed = (url: string) => (URL.canParse(url) ? new URL(url) : undefined);
const isClaudeHost = (host: string) => CLAUDE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

/** A link of the app that opens in the browser window; every other one belongs to the system's browser. */
export function opensInBrowser(url: string): boolean {
  const u = parsed(url);
  return u?.protocol === "https:" && isClaudeHost(u.hostname);
}

/** A new window asked from the browser window: stays in the app (Claude, sign-in) or goes to the system's browser. */
export function popupStays(url: string): boolean {
  if (url === "about:blank" || opensInBrowser(url)) return true;
  const u = parsed(url);
  return u?.protocol === "https:" && SIGN_IN_HOSTS.includes(u.hostname);
}

/** Where the window itself may go: any secure page, since a company's sign-in redirects wherever it wants. */
export const browserMayGo = (url: string) => parsed(url)?.protocol === "https:";

/** The window has no address bar: its title starts with who the page is from. */
export function browserTitle(url: string, pageTitle: string): string {
  const u = parsed(url);
  const host = u?.protocol === "https:" ? u.hostname : "";
  return [host, pageTitle].filter(Boolean).join(" — ") || "Maalem";
}

/** Only the copy buttons of Claude's pages: no microphone, camera, notifications, location, nor reading the clipboard. */
export const browserMayUse = (permission: string, requestingUrl: string | undefined) =>
  permission === "clipboard-sanitized-write" && !!requestingUrl && opensInBrowser(requestingUrl);
