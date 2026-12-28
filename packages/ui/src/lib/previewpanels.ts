import type { PreviewState } from "@maalem/protocol";

/**
 * The panels known to have something to show: what the agent asked for, what the daemon vouches for (`useful`), artifacts once
 * there are some. Before the daemon's first answer for a session (new selection) nothing more is offered, so panels never
 * flash in and then out. An older daemon sends no `useful`: then whatever it did not report idle.
 */
export const usefulPreviewKeys = (keys: string[], state: PreviewState | undefined, hasArtifacts: () => boolean): string[] =>
  keys.filter((k) => {
    if (state?.shown.includes(k)) return true;
    if (state?.hidden.includes(k)) return false;
    if (k === "artifacts") return hasArtifacts();
    if (!state) return false;
    return state.useful ? state.useful.includes(k) : true;
  });

/**
 * What the Aperçu offers and shows: the useful panels, plus the one chosen for the session (opened by hand from "Others", or by its agent), which stays offered. Without a choice, the first useful one, else the services.
 */
export function offeredPreview(allowed: string[], useful: string[], choice: string | undefined): { keys: string[]; sub: string } {
  const listed = allowed.filter((k) => useful.includes(k));
  const sub = choice && allowed.includes(choice) ? choice : listed[0] ?? (allowed.includes("services") ? "services" : allowed[0] ?? "services");
  return { keys: allowed.filter((k) => k === sub || listed.includes(k)), sub };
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
