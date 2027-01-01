import { endsTurn, startsTurn, type SessionEvent, type SessionSummary } from "@maalem/protocol";
import { formatTag, t } from "@/i18n";
import { atWork, awaitedSaid, type AttentionItem } from "./attention";
import { toolLabel } from "./toolview";
import { buildTranscript } from "./transcript";

/** What a session does right now and since when, in a few words: the second line of the left column, and the Overview. */

/** When the agent last went to work (a prompt, or by itself) and when it last stopped. */
export function turnSpan(events: SessionEvent[]): { start?: number; end?: number } {
  const start = events.findLast(startsTurn)?.ts;
  const end = events.findLast(endsTurn)?.ts;
  return { ...(start !== undefined ? { start } : {}), ...(end !== undefined ? { end } : {}) };
}

/**
 * The daemon says both times with the list of sessions; the log says them too, but while it loads its last turn is an old one ("15 h" for
 * a session that had just answered): whichever is later is right.
 */
export function latestSpan(s: Pick<SessionSummary, "turnStartedAt" | "turnEndedAt">, log: { start?: number; end?: number }): { start?: number; end?: number } {
  const start = Math.max(s.turnStartedAt ?? 0, log.start ?? 0), end = Math.max(s.turnEndedAt ?? 0, log.end ?? 0);
  return { ...(start ? { start } : {}), ...(end ? { end } : {}) };
}

/** What the agent's running call says it does, "" between two calls (`roots`: the worktrees, left out of the paths). */
export function doing(events: SessionEvent[], roots: string[]): string {
  const from = events.findLastIndex((e) => e.kind === "user_prompt");
  const running = buildTranscript(events.slice(from + 1)).findLast((i) => (i.kind === "tool" && (i.status === "in_progress" || i.status === "pending")) || (i.kind === "compaction" && i.state === "running"));
  if (running?.kind === "compaction") return t("transcriptLib.compacting");
  if (running?.kind !== "tool") return "";
  const { verb, target } = toolLabel(running, roots);
  return [verb, target].filter(Boolean).join(" ");
}

/** What a person last asked of the session, as one line. */
export function lastAsked(events: SessionEvent[]): string {
  const asked = events.findLast((e) => {
    const by = (e.data as { by?: unknown } | null)?.by;
    return e.kind === "user_prompt" && typeof by === "string" && !by.startsWith("agent:");
  });
  const text = (asked?.data as { text?: unknown } | undefined)?.text;
  return typeof text === "string" ? (text.split("\n").find((l) => l.trim()) ?? "").trim().slice(0, 200) : "";
}

/** "6 min", "3 h", "yesterday", "4 d", else the date; "" for less than a minute. */
export function sinceWhen(ts: number | undefined, now: number): string {
  if (ts === undefined) return "";
  const min = Math.floor((now - ts) / 60_000);
  if (min < 1) return "";
  if (min < 60) return t("sessionNow.minutes", { n: min });
  const day = (x: number) => new Date(x).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(ts)) / 86_400_000);
  if (days < 1) return t("sessionNow.hours", { n: Math.floor(min / 60) });
  if (days === 1) return t("sessionNow.yesterday");
  if (days < 7) return t("sessionNow.days", { n: days });
  return new Date(ts).toLocaleDateString(formatTag.value, { day: "numeric", month: "short" });
}

/** The state of a session in words with since when; what it waits on (`item`, its entry in `attentionItems`) first. */
export function sessionLine(s: Pick<SessionSummary, "missing" | "state" | "turnStartedAt" | "turnEndedAt" | "pendingApprovals" | "ownTurn" | "background">, o: { item?: AttentionItem; span: { start?: number; end?: number }; unread: number; now: number }): string {
  const since = (what: string, ts?: number) => [t(`sessionNow.${what}`), sinceWhen(ts, o.now)].filter(Boolean).join(", ");
  if (s.state === "closed") return t("sessionNow.closed");
  if (o.item?.kind === "approval" || s.state === "waiting-approval" || s.pendingApprovals > 0) return t("sessionNow.approval");
  if (s.missing) return t("sessionNow.missing");
  if (s.state === "failed") return t("sessionNow.failed");
  if (o.item?.kind === "pull") return t("sessionNow.pull");
  if (o.item?.kind === "handoff") return t("sessionNow.handoff");
  if (s.state === "starting") return t("sessionNow.starting");
  if (atWork(s)) return since("working", o.span.start);
  const waits = awaitedSaid(s);
  if (waits) return waits;
  // both times of the same list: the turn that was asked for never ended (the daemon stopped under it)
  if (s.turnStartedAt !== undefined && s.turnStartedAt > (s.turnEndedAt ?? 0)) return since("interrupted", s.turnStartedAt);
  if (o.unread) return t("sessionNow.toReview");
  return o.span.end === undefined ? t("sessionNow.ready") : since("done", o.span.end);
}
