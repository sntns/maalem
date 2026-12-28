import { compactionOf, toolMetaOf, type SessionEvent, type ToolMetaFields } from "@maalem/protocol";
import { slimEvent } from "./slim.js";

/**
 * How the log a page has not seen is cut up to be sent. One message per session made the page wait without a sign of
 * progress, and a long session's one (9 MB) came close to what a WebRTC page accepts (RTC_MAX_CHUNKS): beyond it the
 * session never loaded at all.
 */
export const REPLAY_BATCH = 256 * 1024;
/** How much of the conversation a first load brings whole; before that, what was said comes too, and what was done only when asked (`log_earlier`). */
export const REPLAY_RECENT = 512 * 1024;

type Update = ToolMetaFields & { sessionUpdate?: string; messageId?: string; content?: { type?: string; text?: string }; rawOutput?: unknown };
const dataOf = (ev: SessionEvent): Update | undefined => {
  if (ev.kind !== "update") return undefined;
  const data = ev.data as (Update & { update?: Update }) | undefined;
  return data?.update ?? data;
};
const updateOf = (ev: SessionEvent) => dataOf(ev)?.sessionUpdate;
const isCommandList = (ev: SessionEvent) => updateOf(ev) === "available_commands_update";

/**
 * What only shows the conversation (the bulk of a log). Everything else is read over the whole log (usage, queue, audit,
 * checks, turns…), so it is always sent.
 */
const CONTENT = new Set(["tool_call_update", "agent_message_chunk", "agent_thought_chunk"]);
const isContent = (ev: SessionEvent) => ev.kind === "agent_log" || ev.kind === "imported" || (CONTENT.has(updateOf(ev) ?? "") && !compactionOf(dataOf(ev)));
/** What the agent told the person (not what one of its subagents said): little, and a conversation without it reads as lost. */
const isSaid = (ev: SessionEvent) => updateOf(ev) === "agent_message_chunk" && !toolMetaOf(dataOf(ev)).parentId;
/** What a first load leaves out of the older conversation, and `earlierBatches` brings. */
const isLeftOut = (ev: SessionEvent) => isContent(ev) && !isSaid(ev);

/**
 * An answer is stored a few words at a time, each with ten times its weight around it: the pieces that follow each other become one
 * event, at the place of the last (the page's cursor moves past them all).
 */
function joinSaid(events: SessionEvent[]): SessionEvent[] {
  const out: SessionEvent[] = [];
  for (const ev of events) {
    const last = out.at(-1), a = last && isSaid(last) ? dataOf(last) : undefined, b = isSaid(ev) ? dataOf(ev) : undefined;
    if (a && b && a.messageId === b.messageId && typeof a.content?.text === "string" && typeof b.content?.text === "string") out[out.length - 1] = { ...ev, data: { ...b, content: { ...b.content, text: a.content.text + b.content.text } } };
    else out.push(ev);
  }
  return out;
}

const isMessage = (ev: SessionEvent) => ev.kind === "user_prompt" || updateOf(ev) === "user_message_chunk";

type Sized = { ev: SessionEvent; length: number };

/**
 * Where the recent part of the conversation begins: at a message of the person when one is close enough to `budget`,
 * else at a tool call (a single turn can weigh megabytes). 0 = from the start.
 */
function recentStart(log: Sized[], budget: number): number {
  let size = 0;
  let message: { at: number; size: number } | undefined;
  let step: number | undefined;
  for (let i = log.length - 1; i >= 0; i--) {
    const { ev, length } = log[i]!;
    if (isContent(ev)) size += length;
    if (size > budget && step !== undefined) return message && message.size >= budget / 4 ? message.at : step;
    if (isMessage(ev)) message = { at: i, size };
    if (isMessage(ev) || updateOf(ev) === "tool_call") step = i;
  }
  return 0;
}

/** What was said before a conversation was imported is one event: the same cut inside it (`reduced`), replaced by the whole one when asked. */
function saidBefore(ev: SessionEvent): SessionEvent {
  const d = ev.data as { entries?: SessionEvent[] };
  return { ...ev, data: { ...d, entries: joinSaid((d.entries ?? []).filter((e) => !isLeftOut(e))), reduced: true } };
}

export interface ReplayBatch {
  list: SessionEvent[];
  /** How many events follow this batch. */
  left: number;
  /** Set when older content was left out: before this seq the conversation has what was said, not what was done. */
  from?: number;
}

const sized = (events: readonly SessionEvent[]): Sized[] =>
  events.map((e) => {
    const ev = slimEvent(e);
    return { ev, length: JSON.stringify(ev).length };
  });

function cut(log: Sized[], max: number, from?: number): ReplayBatch[] {
  const batches: ReplayBatch[] = [];
  let list: SessionEvent[] = [];
  let size = 0;
  const push = (left: number) => batches.push({ list, left, ...(from === undefined ? {} : { from }) });
  log.forEach(({ ev, length }, i) => {
    if (list.length && size + length > max) {
      push(log.length - i);
      list = [];
      size = 0;
    }
    list.push(ev);
    size += length;
  });
  if (list.length) push(0);
  return batches;
}

/**
 * The events after `after`, in batches of about `max` characters. With `recent`, a first load (`after` = 0) brings the last part of
 * the conversation whole, about that many characters, and of what is older only what was said.
 */
export function replayBatches(events: readonly SessionEvent[], after: number, { max = REPLAY_BATCH, recent }: { max?: number; recent?: number } = {}): ReplayBatch[] {
  const unseen = events.filter((e) => e.seq > after);
  // The agent repeats its whole list of commands again and again (a third of a long log); only the latest still says anything.
  const lastCommands = unseen.findLast(isCommandList);
  const fresh = sized(unseen.filter((e) => e === lastCommands || !isCommandList(e)));
  const start = recent === undefined || after > 0 ? 0 : recentStart(fresh, recent);
  const older = fresh.slice(0, start).map((x) => x.ev);
  if (!older.some(isLeftOut)) return cut(fresh, max);
  return cut([...sized(joinSaid(older.flatMap((e) => (e.kind === "imported" ? [saidBefore(e)] : isLeftOut(e) ? [] : [e])))), ...fresh.slice(start)], max, fresh[start]!.ev.seq);
}

/** What a first load left out of the conversation before `before`. */
export const earlierBatches = (events: readonly SessionEvent[], before: number, max = REPLAY_BATCH): ReplayBatch[] =>
  cut(sized(events.filter((e) => e.seq < before && isLeftOut(e))), max);
