import { eventAs, type PreviewState, type SessionEvent } from "@maalem/protocol";

/**
 * The panels known to have something to show: what the agent asked for, what the daemon vouches for (`useful`), artifacts once
 * there are some. It only decides what opens without a choice (`viewToShow`): the row of tabs does not follow it. An older daemon
 * sends no `useful`: then whatever it did not report idle.
 */
export const usefulPreviewKeys = (keys: string[], state: PreviewState | undefined, hasArtifacts: () => boolean): string[] =>
  keys.filter((k) => {
    if (state?.shown.includes(k)) return true;
    if (state?.hidden.includes(k)) return false;
    if (k === "artifacts") return hasArtifacts();
    if (!state) return false;
    return state.useful ? state.useful.includes(k) : true;
  });

/** The views the session's agent asked for and did not put away since, from its log: known with the log, never a moment later. */
export function askedPanels(events: readonly SessionEvent[]): string[] {
  const asked = new Set<string>();
  for (const e of events) {
    const p = eventAs(e, "preview")?.data;
    if (typeof p?.panel !== "string") continue;
    if (p.action === "show") asked.add(p.panel);
    else asked.delete(p.panel);
  }
  return [...asked];
}

/** The view a session's pane shows: the one chosen for it (by hand or by its agent), else the first of the row with something to show, else the first of the row. */
export function viewToShow(o: { row: string[]; more: string[]; useful: string[]; choice: string | undefined }): string {
  const mine = [...o.row, ...o.more];
  if (o.choice && mine.includes(o.choice)) return o.choice;
  return mine.find((k) => o.useful.includes(k)) ?? mine[0] ?? "services";
}

/** Which panel each session was left on, by session id, the last ones chosen last. */
export const CHOSEN_KEY = "maalem.preview.chosen";
const CHOSEN_MAX = 100;
export function readChosen(store: Pick<Storage, "getItem">): Record<string, string> {
  try {
    const v = JSON.parse(store.getItem(CHOSEN_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
  } catch {
    return {};
  }
}
export function keepChosen(all: Record<string, string>, session: string, key: string | undefined): Record<string, string> {
  const rest = Object.entries(all).filter(([id]) => id !== session);
  return Object.fromEntries([...rest, ...(key ? [[session, key]] : [])].slice(-CHOSEN_MAX));
}
