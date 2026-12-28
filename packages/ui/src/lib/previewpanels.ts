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
