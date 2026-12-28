import { ref, watch } from "vue";

/** Sidebar blocks the reader folds; remembered across visits. */
function remembered(key: string, fallback: boolean) {
  const r = ref((localStorage.getItem(key) ?? (fallback ? "1" : "0")) !== "0");
  watch(r, (v) => localStorage.setItem(key, v ? "1" : "0"));
  return r;
}
/** The recovered sessions of the workspace, in the list of sessions. */
export const keptOpen = remembered("maalem.kept.open", true);
export const reposOpen = remembered("maalem.repos.open", true);
/** Width in pixels of a column the person can widen. */
export function columnWidth(name: string, fallback: number) {
  const key = `maalem.column.${name}`;
  const width = ref(Number(localStorage.getItem(key)) || fallback);
  watch(width, (v) => localStorage.setItem(key, String(v)));
  return width;
}
/** The side panel: docked, or hidden. */
export const sidebarOpen = remembered("maalem.sidebar.open", true);
/** The side panel (sessions and their files, tasks) goes with a session, here or outside, or a task: the other pages take the whole width. */
export const panelFits = (view: string) => view === "session" || view === "task" || view === "external";
/** Whether the side panel is on screen: docked, on a page it goes with, and not given way to a maximized pane (which only the session page has). Every reader asks this, never `sidebarOpen` alone. */
export const panelShown = (o: { sidebarOpen: boolean; view: string; maximized: boolean }) => o.sidebarOpen && panelFits(o.view) && !(o.maximized && o.view === "session");
/**
 * Escape gives the Transcript back from a maximized pane, unless it is for something on top (a menu, a dialog, a picture shown
 * large) or for the field being typed in. Read in the capture phase, before those close themselves.
 */
export const escapeRestoresPane = (o: { maximized: boolean; inField: boolean; overlay: boolean }) => o.maximized && !o.inField && !o.overlay;

/**
 * What the Workspace panel's file tree shows: the open session's files, or the repositories' own folders. The choice is offered
 * only when the two differ: a session with a worktree of its own, or a repository of the workspace it does not work on. A session
 * working in the repositories' own folders has one tree; with no session open there are only the repositories.
 */
export function explorerSource(o: { session?: { mounts: { repoId: string; repo: string; worktree: string }[] }; repoIds: string[]; chosen: "repos" | "session" }): { mode: "repos" | "session"; switchable: boolean } {
  if (!o.session) return { mode: "repos", switchable: false };
  const own = o.session.mounts.some((m) => m.worktree !== m.repo);
  const elsewhere = o.repoIds.some((id) => !o.session!.mounts.some((m) => m.repoId === id));
  return own || elsewhere ? { mode: o.chosen, switchable: true } : { mode: "session", switchable: false };
}
