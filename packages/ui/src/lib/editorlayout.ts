/**
 * The editor area: groups of tabs, arranged in horizontal and vertical splits (VS Code model).
 * Pure functions over a plain tree so they can be tested without Vue.
 */

export type Panel = "transcript" | "review" | "preview";
export type Tab =
  | { id: string; kind: "panel"; panel: Panel }
  /** a file of a repository's checkout (scope "repo") or of a session's worktree (scope "session") */
  | { id: string; kind: "file"; scope: "repo" | "session"; owner: string; path: string };
export type TabSpec = { kind: "panel"; panel: Panel } | { kind: "file"; scope: "repo" | "session"; owner: string; path: string };

export type Group = { type: "group"; id: string; tabs: Tab[]; active: string | null };
/** "row" lays its children side by side, "column" stacks them */
export type Split = { type: "split"; id: string; dir: "row" | "column"; children: Node[] };
export type Node = Group | Split;
export type Side = "left" | "right" | "top" | "bottom";
export type EditorState = { root: Node; focused: string };

let counter = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const tabKey = (t: TabSpec) => (t.kind === "panel" ? `panel:${t.panel}` : `file:${t.scope}:${t.owner}:${t.path}`);
const toTab = (s: TabSpec): Tab => ({ ...s, id: tabKey(s) }) as Tab;

export function defaultState(): EditorState {
  const id = uid("g");
  const panels: Panel[] = ["transcript", "review", "preview"];
  return { root: { type: "group", id, tabs: panels.map((p) => toTab({ kind: "panel", panel: p })), active: "panel:transcript" }, focused: id };
}

export function groups(n: Node): Group[] {
  return n.type === "group" ? [n] : n.children.flatMap(groups);
}
export const findGroup = (s: EditorState, id: string) => groups(s.root).find((g) => g.id === id);
export const groupOfTab = (s: EditorState, tabId: string) => groups(s.root).find((g) => g.tabs.some((t) => t.id === tabId));

/** Replace the node with this id by whatever `fn` returns (null removes it). */
function rewrite(n: Node, id: string, fn: (n: Node) => Node | null): Node | null {
  if (n.id === id) return fn(n);
  if (n.type === "group") return n;
  const children = n.children.flatMap((c) => {
    const r = rewrite(c, id, fn);
    return r ? [r] : [];
  });
  return normalize({ ...n, children });
}
/** A split with one child is that child; a split inside a split of the same direction is flattened. */
function normalize(n: Split): Node {
  const children = n.children.flatMap((c) => (c.type === "split" && c.dir === n.dir ? c.children : [c]));
  return children.length === 1 ? children[0]! : { ...n, children };
}
const setRoot = (s: EditorState, r: Node | null) => {
  s.root = r ?? defaultEmpty(s);
  if (!findGroup(s, s.focused)) s.focused = groups(s.root)[0]!.id;
};
function defaultEmpty(s: EditorState): Group {
  const id = uid("g");
  s.focused = id;
  return { type: "group", id, tabs: [], active: null };
}

/** Open a tab, or focus it where it already is. */
export function openTab(s: EditorState, spec: TabSpec, groupId?: string): Tab {
  const tab = toTab(spec);
  const existing = groupOfTab(s, tab.id);
  if (existing) {
    existing.active = tab.id;
    s.focused = existing.id;
    return tab;
  }
  const g = (groupId && findGroup(s, groupId)) || findGroup(s, s.focused) || groups(s.root)[0]!;
  g.tabs.push(tab);
  g.active = tab.id;
  s.focused = g.id;
  return tab;
}

export function activate(s: EditorState, groupId: string, tabId: string) {
  const g = findGroup(s, groupId);
  if (g?.tabs.some((t) => t.id === tabId)) g.active = tabId;
  s.focused = groupId;
}

function detach(s: EditorState, tabId: string): { tab: Tab; from: Group } | null {
  const from = groupOfTab(s, tabId);
  if (!from) return null;
  const i = from.tabs.findIndex((t) => t.id === tabId);
  const [tab] = from.tabs.splice(i, 1);
  if (from.active === tabId) from.active = (from.tabs[i] ?? from.tabs[i - 1])?.id ?? null;
  return { tab: tab!, from };
}
/** Drop a group that has no tab left (the last remaining group stays, empty). */
function pruneEmpty(s: EditorState, g: Group) {
  if (g.tabs.length || groups(s.root).length <= 1) return;
  setRoot(s, rewrite(s.root, g.id, () => null));
}

/** The conversation always has a tab: without it there is nowhere left to talk to the agent. */
export const TRANSCRIPT = tabKey({ kind: "panel", panel: "transcript" });

export function closeTab(s: EditorState, tabId: string) {
  if (tabId === TRANSCRIPT) return;
  const d = detach(s, tabId);
  if (d) pruneEmpty(s, d.from);
}
export function closeOthers(s: EditorState, tabId: string) {
  const g = groupOfTab(s, tabId);
  if (g) {
    g.tabs = g.tabs.filter((t) => t.id === tabId || t.id === TRANSCRIPT);
    g.active = tabId;
  }
}

/** Move a tab into another group (at `index`, default the end). */
export function moveTab(s: EditorState, tabId: string, toGroupId: string, index?: number) {
  const to = findGroup(s, toGroupId);
  if (!to) return;
  const d = detach(s, tabId);
  if (!d) return;
  to.tabs.splice(index ?? to.tabs.length, 0, d.tab);
  to.active = d.tab.id;
  s.focused = to.id;
  if (d.from !== to) pruneEmpty(s, d.from);
}

/** Close a group with its tabs; the transcript moves to another group. */
export function closeGroup(s: EditorState, groupId: string) {
  const other = groups(s.root).find((g) => g.id !== groupId);
  for (const t of [...(findGroup(s, groupId)?.tabs ?? [])]) {
    if (t.id !== TRANSCRIPT) closeTab(s, t.id);
    else if (other) moveTab(s, t.id, other.id, 0);
  }
}

/** Put a tab in a new group beside (or above, below) another one. */
export function splitTab(s: EditorState, targetGroupId: string, side: Side, tabId: string): string | null {
  const target = findGroup(s, targetGroupId);
  const src = groupOfTab(s, tabId);
  if (!target || !src) return null;
  if (src === target && target.tabs.length < 2) return null; // nothing left to leave behind
  const d = detach(s, tabId)!;
  const g: Group = { type: "group", id: uid("g"), tabs: [d.tab], active: d.tab.id };
  const dir = side === "left" || side === "right" ? "row" : "column";
  const before = side === "left" || side === "top";
  setRoot(
    s,
    rewrite(s.root, target.id, (n) => ({ type: "split", id: uid("s"), dir, children: before ? [g, n] : [n, g] })),
  );
  if (d.from !== target) pruneEmpty(s, d.from);
  s.focused = g.id;
  return g.id;
}

/** Keep only what still makes sense: unknown shapes become the default layout. */
export function restore(raw: unknown): EditorState {
  try {
    const s = raw as EditorState;
    const ok = (n: Node): boolean => (n.type === "group" ? Array.isArray(n.tabs) && typeof n.id === "string" : n.type === "split" && Array.isArray(n.children) && n.children.length > 1 && n.children.every(ok));
    if (s && ok(s.root) && typeof s.focused === "string") {
      // layouts saved when there was a Code view: it no longer exists
      for (const g of groups(s.root)) {
        g.tabs = g.tabs.filter((t) => !(t.kind === "panel" && (t.panel as string) === "code"));
        if (g.active && !g.tabs.some((t) => t.id === g.active)) g.active = g.tabs[0]?.id ?? null;
      }
      // layouts saved when the transcript could be closed
      if (!groupOfTab(s, TRANSCRIPT)) groups(s.root)[0]!.tabs.unshift(toTab({ kind: "panel", panel: "transcript" }));
      for (const g of groups(s.root)) g.active ??= g.tabs[0]?.id ?? null;
      if (!findGroup(s, s.focused)) s.focused = groups(s.root)[0]!.id;
      return s;
    }
  } catch {
    /* fall through */
  }
  return defaultState();
}

/*
 * The session pane (layout "A2"): the Transcript is the centre of the session page, and everything else
 * (Review, the Aperçu, files) opens in one pane at its right, as that pane's tabs. No splits.
 * Mutating functions, like the tree above, so the store can keep one reactive object.
 */

/** What the pane can show: every panel but the Transcript, which is the page itself. */
export type PanePanel = Exclude<Panel, "transcript">;
export type PaneSpec = { kind: "panel"; panel: PanePanel } | Extract<TabSpec, { kind: "file" }>;
export type PaneState = {
  tabs: Tab[];
  active: string | null;
  /** The pane is on screen. Closing it keeps its tabs, so it opens again as it was. */
  open: boolean;
  /** The pane takes the whole width (the Transcript and the side panel give way). Only while open. */
  maximized: boolean;
};

export const REVIEW = tabKey({ kind: "panel", panel: "review" });

export const defaultPane = (): PaneState => ({ tabs: [], active: null, open: false, maximized: false });

/** Open a tab in the pane (or bring it to the front where it is) and show the pane. */
export function openInPane(p: PaneState, spec: PaneSpec): Tab {
  const tab = toTab(spec);
  if (!p.tabs.some((t) => t.id === tab.id)) p.tabs.push(tab);
  p.active = tab.id;
  p.open = true;
  return tab;
}

export function activatePaneTab(p: PaneState, tabId: string) {
  if (p.tabs.some((t) => t.id === tabId)) p.active = tabId;
}

/** Hide the pane; its tabs stay for next time. */
export function closePane(p: PaneState) {
  p.open = false;
  p.maximized = false;
}

/** Whether a tab is drawn under this session: files of another session's worktree are kept but not shown. */
const visibleTo = (sessionId: string | null) => (t: Tab) => t.kind !== "file" || t.scope !== "session" || t.owner === sessionId;

/** Close a tab; a visible neighbour takes its place, and the pane closes with the last tab this session can see. */
export function closePaneTab(p: PaneState, tabId: string, sessionId: string | null) {
  const shown = p.tabs.filter(visibleTo(sessionId));
  const i = shown.findIndex((t) => t.id === tabId);
  p.tabs = p.tabs.filter((t) => t.id !== tabId);
  if (i < 0) return;
  shown.splice(i, 1);
  if (p.active === tabId) p.active = (shown[i] ?? shown[i - 1])?.id ?? null;
  if (!shown.length) closePane(p);
}

/** The header's Review button: shows the Review, or hides the pane when the Review is what it shows. */
export function toggleReview(p: PaneState) {
  if (p.open && p.active === REVIEW) closePane(p);
  else openInPane(p, { kind: "panel", panel: "review" });
}

/** Only an open pane with something in it can take the whole width. */
export function setMaximized(p: PaneState, on: boolean) {
  p.maximized = on && p.open && p.active !== null;
}

/**
 * What to draw for the selected session: its tabs (see `visibleTo`), the active one, and whether the pane is
 * open or maximized, which it never is with nothing to show.
 */
export function paneView(p: PaneState, sessionId: string | null): PaneState {
  const tabs = p.tabs.filter(visibleTo(sessionId));
  const active = tabs.some((t) => t.id === p.active) ? p.active : (tabs[0]?.id ?? null);
  const open = p.open && active !== null;
  return { tabs, active, open, maximized: open && p.maximized };
}

const PANE_PANELS: readonly string[] = ["review", "preview"] satisfies PanePanel[];
/** A stored tab rebuilt from its parts (its id included), or null when it no longer means anything. */
function paneTab(raw: unknown): Tab | null {
  const t = raw as Record<string, unknown> | null;
  if (!t || typeof t !== "object") return null;
  if (t.kind === "panel" && typeof t.panel === "string" && PANE_PANELS.includes(t.panel)) return toTab({ kind: "panel", panel: t.panel as PanePanel });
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
