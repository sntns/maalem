import { ref, watch } from "vue";

/** Sidebar blocks the reader folds; remembered across visits. */
function remembered(key: string, fallback: boolean) {
  const r = ref((localStorage.getItem(key) ?? (fallback ? "1" : "0")) !== "0");
  watch(r, (v) => localStorage.setItem(key, v ? "1" : "0"));
  return r;
}
/** The recovered sessions of the workspace, in the list of sessions. */
export const keptOpen = remembered("maalem.kept.open", true);
/** Width in pixels of a column the person can widen. */
export function columnWidth(name: string, fallback: number) {
  const key = `maalem.column.${name}`;
  const width = ref(Number(localStorage.getItem(key)) || fallback);
  watch(width, (v) => localStorage.setItem(key, String(v)));
  return width;
}
/** The left column: shown, or hidden (its own key: a side panel hidden before the column must not hide the navigation). */
export const navOpen = remembered("maalem.nav.open", true);
/** Whether the left column is on screen: shown, and not given way to a maximized pane (which only the session page has). Every reader asks `navShown` (lib/activity.ts), never `navOpen` alone. */
export const columnShown = (o: { open: boolean; view: string; maximized: boolean }) => o.open && !(o.maximized && o.view === "session");
/**
 * Escape gives the Transcript back from a maximized pane, unless it is for something on top (a menu, a dialog, a picture shown
 * large) or for the field being typed in. Read in the capture phase, before those close themselves.
 */
export const escapeRestoresPane = (o: { maximized: boolean; inField: boolean; overlay: boolean }) => o.maximized && !o.inField && !o.overlay;
