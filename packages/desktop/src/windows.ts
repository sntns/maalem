/**
 * The app's windows, one per workspace: which one a link belongs to, and where they were, to open them again at the next start.
 * No Electron here: the glue is in main.ts.
 */

import { opensInBrowser } from "./browser.js";

export interface Bounds { x: number; y: number; width: number; height: number }
/** `search`: what the window showed, as its page's address says it (`?w=<workspace>`, and `&d=<daemon>` through the hosted service). */
/** `browser`: the page of Claude's open in its pane, and the share of the width the pane took. */
export interface SavedWindow { search: string; bounds: Bounds; maximized?: boolean; fullScreen?: boolean; browser?: string; ratio?: number }

export const DEFAULT_SIZE = { width: 1400, height: 900 };
const MIN = { width: 480, height: 360 };
/** More than anybody arranges: a damaged file must not open windows without end. */
const MOST = 12;

/** The part of a page's address that says what its window shows; undefined for a page that is not the app's own (another origin, a file it serves). */
export function searchOf(url: string, origin: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const u = new URL(url);
  if (u.origin !== origin || u.pathname !== "/") return undefined;
  const kept = new URLSearchParams();
  for (const k of ["w", "d"]) {
    const v = u.searchParams.get(k);
    if (v) kept.set(k, v);
  }
  return kept.size ? `?${kept}` : "";
}

/** The window that already shows what `url` asks for: brought forward instead of opening another. None for an address without a workspace. */
export function windowShowing<T>(open: { window: T; url: string }[], url: string, origin: string): T | undefined {
  const asked = searchOf(url, origin);
  return asked?.includes("w=") ? open.find((o) => searchOf(o.url, origin) === asked)?.window : undefined;
}

/** What is written for the next start. `daemon` names the daemon the windows were on: another one's workspaces are not these. */
export const writeWindows = (daemon: string, windows: SavedWindow[]): string => JSON.stringify({ daemon, windows: windows.slice(-MOST) });

/** The windows of the last run on this daemon, each workspace once; none when the file is missing, damaged or about another daemon. */
export function readWindows(text: string, daemon: string): SavedWindow[] {
  let saved: { daemon?: unknown; windows?: unknown };
  try {
    saved = JSON.parse(text) as typeof saved;
  } catch {
    return [];
  }
  if (saved?.daemon !== daemon || !Array.isArray(saved.windows)) return [];
  const out = new Map<string, SavedWindow>();
  for (const w of saved.windows as (Partial<SavedWindow> | null)[]) {
    const b = w?.bounds;
    if (!w || typeof w.search !== "string" || !b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) continue;
    const search = searchOf(`http://maalem.invalid/${w.search}`, "http://maalem.invalid");
    if (search === undefined || out.has(search)) continue;
    out.set(search, { search, bounds: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }, ...(w.maximized === true ? { maximized: true } : {}), ...(w.fullScreen === true ? { fullScreen: true } : {}), ...(typeof w.browser === "string" && opensInBrowser(w.browser) ? { browser: w.browser, ...(Number.isFinite(w.ratio) ? { ratio: w.ratio! } : {}) } : {}) });
  }
  return [...out.values()].slice(-MOST);
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

/**
 * Where a window goes back: as it was when one can still take it by its top, inside the display that holds most of it; else in the
 * middle of the main display (its own was unplugged). `areas`: what each display leaves to windows, the main one first.
 */
export function placeWindow(b: Bounds, areas: Bounds[]): Bounds {
  const across = (a: Bounds) => Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
  const down = (a: Bounds) => Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
  // its top, where one drags it, has to be on that display
  const home = areas.filter((a) => across(a) >= 100 && down(a) >= 40 && b.y >= a.y - 8).sort((p, q) => across(q) * down(q) - across(p) * down(p))[0];
  const area = home ?? areas[0];
  if (!area) return b;
  const width = clamp(b.width, MIN.width, area.width);
  const height = clamp(b.height, MIN.height, area.height);
  if (home) return { x: b.x, y: Math.max(b.y, area.y), width, height };
  return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height };
}

/** A new window beside the one in front: a little lower and to the right, back to the start of the display when it would go over its edge. */
export function besideWindow(front: Bounds, areas: Bounds[]): Bounds {
  const STEP = 28;
  const area = areas.find((a) => front.x >= a.x && front.x < a.x + a.width && front.y >= a.y && front.y < a.y + a.height) ?? areas[0];
  const next = { ...front, x: front.x + STEP, y: front.y + STEP };
  if (area && (next.x + next.width > area.x + area.width || next.y + next.height > area.y + area.height)) Object.assign(next, { x: area.x, y: area.y });
  return placeWindow(next, areas);
}
