/**
 * What the app is on this machine, and which page its window shows. Either only an interface, like the phone app (the hosted
 * service's page, which reaches the person's daemons), or an interface and a daemon of this machine. No Electron here.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const DEFAULT_SERVICE = "https://maalem.dev";

/** `local`: the page of this machine's daemon, only it. `hosted`: the service's page, all the person's daemons. */
export type View = "local" | "hosted";
export interface ShellConfig {
  /** Run a daemon on this machine. */
  daemon: boolean;
  /** The person's choice of page; without one, the hosted service once this machine's daemon is paired with it. */
  view?: View;
}

const file = (dataDir: string) => path.join(dataDir, "desktop.json");
const readJson = (p: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(readFileSync(p, "utf8")) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export function readShellConfig(dataDir: string): ShellConfig {
  const j = readJson(file(dataDir));
  return { daemon: j.daemon !== false, ...(j.view === "local" || j.view === "hosted" ? { view: j.view } : {}) };
}
export const writeShellConfig = (dataDir: string, config: ShellConfig) => writeFileSync(file(dataDir), JSON.stringify(config));

/** The service this machine's daemon is paired with (`relay.json`, written by the daemon), if it is. */
export function pairedService(dataDir: string): string | undefined {
  const j = readJson(path.join(dataDir, "relay.json"));
  return typeof j.url === "string" && typeof j.token === "string" ? j.url.replace(/\/+$/, "") : undefined;
}

export function viewFor(config: ShellConfig, paired: boolean): View {
  if (!config.daemon) return "hosted";
  return config.view ?? (paired ? "hosted" : "local");
}

/**
 * What a page of the window may be given of the machine, and only the app's own pages: the microphone, to dictate, and writing to the
 * clipboard, for the copy buttons (never reading it). A previewed app or a page an agent published, shown in a frame, has another origin or
 * none.
 */
export function mayUse(permission: string, asked: { mediaTypes?: readonly string[]; requestingUrl?: string }, own: string[]): boolean {
  const audio = permission === "media" && !!asked.mediaTypes?.length && asked.mediaTypes.every((m) => m === "audio");
  if (!audio && permission !== "clipboard-sanitized-write") return false;
  return !!asked.requestingUrl && URL.canParse(asked.requestingUrl) && own.includes(new URL(asked.requestingUrl).origin);
}

/**
 * May the window itself go from `from` to `to`? Only within the app's own pages (the daemon's, the service's), and through
 * GitHub's sign-in, whose cookie must land in this window. Everything else belongs to the system's browser.
 */
export function staysInApp(from: string, to: string, own: string[]): boolean {
  const target = new URL(to);
  if (own.includes(target.origin)) return true;
  if (target.origin !== "https://github.com") return false;
  return new URL(from).origin === "https://github.com" || target.pathname.startsWith("/login");
}
