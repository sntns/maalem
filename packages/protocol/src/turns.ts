/**
 * Which turns of a session a person has read (turn-by-turn review). Derived from the event log: each `turns_seen`
 * entry says that `by` read the turns whose `turn_changes` entries have these `seqs` (or, with `seen: false`,
 * wants to read them again). Per person: two people on one session each have their own.
 */
interface Ev {
  kind: string;
  data: unknown;
}

export function foldTurnsSeen(events: Iterable<Ev>, userId: string): Set<number> {
  const seen = new Set<number>();
  for (const e of events) {
    if (e.kind !== "turns_seen" || typeof e.data !== "object" || e.data === null) continue;
    const d = e.data as { seqs?: unknown; by?: unknown; seen?: unknown };
    if (d.by !== userId || !Array.isArray(d.seqs)) continue;
    for (const s of d.seqs) {
      if (!Number.isInteger(s) || (s as number) <= 0) continue;
      if (d.seen === false) seen.delete(s as number);
      else seen.add(s as number);
    }
  }
  return seen;
}
