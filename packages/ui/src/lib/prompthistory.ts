import type { SessionEvent } from "@maalem/protocol";
import { readCarried } from "@/lib/carried";

/**
 * Up and Down in the composer go through the person's earlier prompts of the session, as in Claude Code's field.
 * The prompts come from the session's `user_prompt` events (the log is the source of truth), never from a list of their own.
 */

/** The person's prompts, newest first, without repeats in a row. A prompt with no author (older logs) counts as theirs, unless it is a message of another session or a notice of Maalem. */
export function promptHistory(events: readonly SessionEvent[], me?: string): string[] {
  const out: string[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind !== "user_prompt") continue;
    const d = e.data as { text?: unknown; by?: unknown; origin?: unknown } | null;
    if (typeof d?.text !== "string" || !d.text.trim()) continue;
    if (me && typeof d.by === "string" && d.by !== me) continue;
    if (!d.by && (d.origin || readCarried(d.text))) continue;
    if (out[out.length - 1] !== d.text) out.push(d.text);
  }
  return out;
}

/** Where the person is in the history: -1 = their own draft, which is kept aside while they look back. */
export interface HistoryPos {
  index: number;
  draft: string;
}
export const atDraft = (draft = ""): HistoryPos => ({ index: -1, draft });

/**
 * What the field keeps when the person leaves it (another session, a reload) while looking back: their own draft, never the old prompt
 * shown at that moment. On the draft itself, what the field holds.
 */
export const keptText = (pos: HistoryPos, current: string) => (pos.index === -1 ? current : pos.draft);

/**
 * One step: `older` (Up) or `newer` (Down). `current` is what the field holds now: leaving the draft keeps it to come back to.
 * Undefined when there is nowhere to go (the oldest prompt reached, or already on the draft): the key keeps its usual job.
 */
export function historyStep(pos: HistoryPos, entries: readonly string[], dir: "older" | "newer", current: string): { pos: HistoryPos; text: string } | undefined {
  const index = pos.index + (dir === "older" ? 1 : -1);
  if (index < -1 || index >= entries.length) return undefined;
  const draft = pos.index === -1 ? current : pos.draft;
  return { pos: { index, draft }, text: index === -1 ? draft : entries[index]! };
}
