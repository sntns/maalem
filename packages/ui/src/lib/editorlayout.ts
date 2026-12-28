/**
 * The session pane: the Transcript is the centre of the session page, and everything else (the code to review, files, checks,
 * the pull request, the workspace's views) opens in one pane at its right, chosen in the row of tabs under the title. Pure functions so they can be tested without Vue.
 */

export type Panel = "transcript" | "review" | "files" | "checks" | "delivery" | "preview";
export type Tab =
  | { id: string; kind: "panel"; panel: Panel }
  /** a file of a repository's checkout (scope "repo") or of a session's worktree (scope "session") */
  | { id: string; kind: "file"; scope: "repo" | "session"; owner: string; path: string };
export type TabSpec = { kind: "panel"; panel: Panel } | { kind: "file"; scope: "repo" | "session"; owner: string; path: string };

/** How layouts were stored before the pane: groups of tabs in splits (read only to migrate them). */
type Group = { type: "group"; id: string; tabs: Tab[]; active: string | null };
type Node = Group | { type: "split"; id: string; dir: "row" | "column"; children: Node[] };

export const tabKey = (t: TabSpec) => (t.kind === "panel" ? `panel:${t.panel}` : `file:${t.scope}:${t.owner}:${t.path}`);
const toTab = (s: TabSpec): Tab => ({ ...s, id: tabKey(s) }) as Tab;

/** The groups of a layout stored before the pane, in order (read only to migrate it). */
function groups(n: Node): Group[] {
  return n.type === "group" ? [n] : n.children.flatMap(groups);
}

// Mutating functions, so the store can keep one reactive object.

/** What the pane can show: every panel but the Transcript, which is the page itself. */
export type PanePanel = Exclude<Panel, "transcript">;
export type PaneSpec = { kind: "panel"; panel: PanePanel } | Extract<TabSpec, { kind: "file" }>;
export type PaneState = {
  tabs: Tab[];
  active: string | null;
  /** The pane is on screen. Closing it keeps its tabs, so it opens again as it was. */
  open: boolean;
  /** The pane takes the whole width (the Transcript and the left column give way). Only while open. */
  maximized: boolean;
};

export const REVIEW = tabKey({ kind: "panel", panel: "review" });
const FILES = tabKey({ kind: "panel", panel: "files" });
const DELIVERY = tabKey({ kind: "panel", panel: "delivery" });

export const defaultPane = (): PaneState => ({ tabs: [], active: null, open: false, maximized: false });

/** Open a tab in the pane (or bring it to the front where it is) and show the pane. */
export function openInPane(p: PaneState, spec: PaneSpec): Tab {
  const tab = toTab(spec);
  if (!p.tabs.some((t) => t.id === tab.id)) p.tabs.push(tab);
  p.active = tab.id;
  p.open = true;
  return tab;
}

/** Bring a tab to the front, showing the pane (a phone's chip opens it). */
export function activatePaneTab(p: PaneState, tabId: string) {
  if (!p.tabs.some((t) => t.id === tabId)) return;
  p.active = tabId;
  p.open = true;
}

/** Hide the pane; its tabs stay for next time. */
export function closePane(p: PaneState) {
  p.open = false;
  p.maximized = false;
}

/** Whether a tab is drawn under this session: files of another session's worktree are kept but not shown. */
const visibleTo = (sessionId: string | null) => (t: Tab) => t.kind !== "file" || t.scope !== "session" || t.owner === sessionId;

/** What a file that goes away leaves: another file, else the tree if it was open (the row of tabs stays on Files), else whatever is `near`. */
const afterFile = (shown: Tab[], near?: Tab) => (near?.kind === "file" ? near : (shown.find((t) => t.kind === "file") ?? shown.find((t) => t.id === FILES) ?? near));

/** Close a tab; a visible neighbour takes its place (a file's is within Files), and the pane closes with the last tab this session can see. */
export function closePaneTab(p: PaneState, tabId: string, sessionId: string | null) {
  const shown = p.tabs.filter(visibleTo(sessionId));
  const i = shown.findIndex((t) => t.id === tabId);
  p.tabs = p.tabs.filter((t) => t.id !== tabId);
  if (i < 0) return;
  const [closed] = shown.splice(i, 1);
  const near = shown[i] ?? shown[i - 1];
  if (p.active === tabId) p.active = (closed!.kind === "file" ? afterFile(shown, near) : near)?.id ?? null;
  if (!shown.length) closePane(p);
}

/** Close every tab this session sees but `tabId`; other sessions' files stay for them. */
export function closeOtherPaneTabs(p: PaneState, tabId: string, sessionId: string | null) {
  const shown = visibleTo(sessionId);
  p.tabs = p.tabs.filter((t) => t.id === tabId || !shown(t));
  if (p.tabs.some((t) => t.id === tabId)) p.active = tabId;
}

/** What the Files tab opens: the file left last, while it is still open for this session, else the tree. */
export const filesTab = (p: PaneState, sessionId: string | null, last: string | null): string | null => p.tabs.find((t) => t.kind === "file" && t.id === last && visibleTo(sessionId)(t))?.id ?? null;

/** Only an open pane with something in it can take the whole width. */
export function setMaximized(p: PaneState, on: boolean) {
  p.maximized = on && p.open && p.active !== null;
}

/**
 * What to draw for the selected session: its tabs (see `visibleTo`), the active one, and whether the pane is
 * open or maximized, which it never is with nothing to show. `delivers`: false for a reviewer's session, which has no pull request.
 */
export function paneView(p: PaneState, sessionId: string | null, { delivers = true } = {}): PaneState {
  const visible = visibleTo(sessionId);
  const tabs = p.tabs.filter((t) => visible(t) && (delivers || t.id !== DELIVERY));
  const active = tabs.some((t) => t.id === p.active) ? p.active : (((p.active?.startsWith("file:") && tabs.find((t) => t.id === FILES)) || tabs[0])?.id ?? null);
  const open = p.open && active !== null;
  return { tabs, active, open, maximized: open && p.maximized };
}

/** The views the pane can show; open files belong to "files". */
export const PANE_PANELS = ["review", "files", "checks", "delivery", "preview"] as const satisfies PanePanel[];
/** A stored tab rebuilt from its parts (its id included), or null when it no longer means anything. */
function paneTab(raw: unknown): Tab | null {
  const t = raw as Record<string, unknown> | null;
  if (!t || typeof t !== "object") return null;
  if (t.kind === "panel" && typeof t.panel === "string" && (PANE_PANELS as readonly string[]).includes(t.panel)) return toTab({ kind: "panel", panel: t.panel as PanePanel });
  if (t.kind === "file" && (t.scope === "repo" || t.scope === "session") && typeof t.owner === "string" && typeof t.path === "string") return toTab({ kind: "file", scope: t.scope, owner: t.owner, path: t.path });
  return null;
}
function dedupe(tabs: Tab[]): Tab[] {
  const seen = new Set<string>();
  return tabs.filter((t) => !seen.has(t.id) && seen.add(t.id));
}

/**
 * Read a stored pane. Layouts saved before the pane (groups and splits) become one pane: their tabs in order,
 * without the Transcript; it opens on what was shown beside the Transcript (the Aperçu the agent opened, a file),
 * or on what was shown instead of it. It never comes back maximized. Unknown shapes give an empty pane.
 */
export function restorePane(raw: unknown): PaneState {
  try {
    const r = raw as Record<string, unknown> | null;
    if (r && Array.isArray(r.tabs)) {
      const tabs = dedupe(r.tabs.map(paneTab).filter((t): t is Tab => t !== null));
      const active = tabs.some((t) => t.id === r.active) ? (r.active as string) : (tabs[0]?.id ?? null);
      return { tabs, active, open: r.open === true && active !== null, maximized: false };
    }
    if (r && r.root && typeof r.root === "object") {
      const all = groups(r.root as Node).filter((g) => Array.isArray(g.tabs));
      const tabs = dedupe(all.flatMap((g) => g.tabs.map(paneTab).filter((t): t is Tab => t !== null)));
      const shown = (g: Group) => tabs.find((t) => t.id === g.active)?.id ?? null;
      const isTranscript = (t: unknown) => !!t && typeof t === "object" && (t as Tab).kind === "panel" && (t as { panel?: unknown }).panel === "transcript";
      const home = all.find((g) => g.tabs.some(isTranscript));
      const beside = all.filter((g) => g !== home).map(shown).find((id) => id !== null);
      const instead = home ? shown(home) : null;
      const active = beside ?? instead ?? null;
      return { tabs, active: active ?? tabs[0]?.id ?? null, open: active !== null, maximized: false };
    }
  } catch {
    /* fall through */
  }
  return defaultPane();
}
