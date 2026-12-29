/**
 * Where the person was, kept so that a reload (a new build, a phone that closed the app to free memory) brings them back
 * there instead of to the first page. A tab's own place wins over the last one used anywhere, as for the workspace.
 */
export interface Place {
  session?: string;
  view?: { kind: string; id?: string; key?: string };
  /** Phone layout: a session was open full screen. */
  detail?: boolean;
}

const KEY = "maalem.place";
/** The pages that can be opened again from what is kept; the others need what only the moment had. */
const KEPT = new Set(["session", "overview", "task", "tasks", "messages", "repos", "ci", "workspace", "settings", "usage", "team", "help", "ext"]);
type Store = Pick<Storage, "getItem" | "setItem">;

/** One per workspace too: the desktop app's windows are reopened with nothing of their tabs, each on its workspace. */
const keyOf = (workspace: string | null | undefined) => (workspace ? `${KEY}:${workspace}` : KEY);

export function readPlace(tab: Store, device: Store, workspace?: string | null): Place {
  try {
    const p = JSON.parse(tab.getItem(KEY) ?? device.getItem(keyOf(workspace)) ?? device.getItem(KEY) ?? "{}") as Place;
    return { ...p, view: p.view && KEPT.has(p.view.kind) ? p.view : undefined };
  } catch {
    return {};
  }
}

export function writePlace(p: Place, tab: Store, device: Store, workspace?: string | null): void {
  const text = JSON.stringify({ ...p, view: p.view && KEPT.has(p.view.kind) ? p.view : undefined });
  tab.setItem(KEY, text);
  device.setItem(KEY, text);
  if (workspace) device.setItem(keyOf(workspace), text);
}
