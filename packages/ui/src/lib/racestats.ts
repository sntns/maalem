import { foldUsage, type SessionEvent } from "@maalem/protocol";

/** What one racer spent: the time its turns took (the one under way up to `now`), and what its agent reported. */
export function raceStats(events: SessionEvent[], now: number) {
  let ms = 0;
  let since: number | undefined;
  for (const e of events) {
    if (e.kind === "user_prompt") since ??= e.ts;
    // a turn ends, or is cut short by the agent going away
    else if (since !== undefined && (e.kind === "turn_end" || e.kind === "agent_exit" || e.kind === "suspended")) {
      ms += e.ts - since;
      since = undefined;
    }
  }
  const { tokens, cost, currency } = foldUsage(events);
  return { ms: since === undefined ? ms : ms + Math.max(0, now - since), tokens: tokens.total, cost, currency };
}
