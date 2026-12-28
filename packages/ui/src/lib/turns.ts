import { foldTurnsSeen, type SessionEvent, type TurnFile, type TurnPart } from "@maalem/protocol";
import type { TranscriptItem } from "./transcript";

/*
 * Turns, for the review (pure, tested). A turn is what one prompt changed in the worktrees: the `turn_changes`
 * event written when it ends. What changed between prompts (the person's own edits, the agent driven from
 * elsewhere) is also a `turn_changes`, marked `outside`: it is shown, never numbered nor counted as to review.
 */

export interface Turn {
  seq: number;
  ts: number;
  /** 1, 2, 3… among the turns that answered a prompt; none for what changed outside one. */
  n?: number;
  outside: boolean;
  /** Every file, paths prefixed by the repository when the session has several. */
  files: TurnFile[];
  /** Over its own files, or over the incoming ones when it brought nothing else (as its card counts). */
  adds: number;
  dels: number;
  /** Files the event left out. */
  more: number;
  /** Answered a prompt and wrote at least one file of its own: something for a person to read. */
  reviewable: boolean;
  /** Who sent the prompt (absent for the queue, the inbox, the daemon). */
  by?: string;
  /** The first thing the agent said in that turn. */
  opening?: string;
}

export type ReviewTarget = { scope: "turn"; seq: number } | { scope: "pending" };

const MAX_OPENING = 200;

/** The first sentence of what the agent said, as one plain line: headings, code blocks and list or emphasis marks left out. */
export function openingSentence(text: string): string {
  let fenced = false;
  let line = "";
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (l.startsWith("```")) fenced = !fenced;
    else if (!fenced && l && !/^#{1,6}\s/.test(l)) {
      line = l.replace(/^(?:[-*+]|\d+\.|>)\s+/, "").replace(/\*\*|__/g, "").trim();
      if (line) break;
    }
  }
  const end = /[.!?…]["'”»)\]`]*(?=\s|$)/.exec(line);
  const chars = Array.from(end ? line.slice(0, end.index + end[0].length) : line); // by code point: never half an emoji
  return chars.length > MAX_OPENING ? `${chars.slice(0, MAX_OPENING).join("").trimEnd()}…` : chars.join("");
}

/**
 * The session's turns in order, from its transcript items. `multiMount`: the session works on several
 * repositories, so paths carry the repository's name (as the turn's card shows them).
 * A turn that is not `outside` always answered a prompt: the daemon writes those only when a prompt's turn ends.
 */
export function turnsOf(multiMount: boolean, items: TranscriptItem[]): Turn[] {
  const out: Turn[] = [];
  let n = 0;
  let prompt: { by?: string; opening?: string } | null = null; // the last prompt, until a turn answers it
  for (const it of items) {
    if (it.kind === "user") prompt = it.by ? { by: it.by } : {};
    else if (it.kind === "agent" && prompt && prompt.opening === undefined && it.text.trim()) prompt.opening = openingSentence(it.text);
    else if (it.kind === "changes") {
      const f = turnFiles(it.parts, multiMount);
      const t: Turn = { seq: it.seq, ts: it.ts, outside: it.outside, files: f.files, adds: f.adds, dels: f.dels, more: f.more, reviewable: !it.outside && f.own.length > 0 };
      if (!it.outside) {
        t.n = ++n;
        if (prompt?.by) t.by = prompt.by;
        if (prompt?.opening) t.opening = prompt.opening;
        prompt = null;
      }
      out.push(t);
    }
  }
  return out;
}

/**
 * The files of one `turn_changes` entry, as its card and the review count them: what came from the default
 * branch (`incoming`) is set apart unless it is all there is. Reads older entries defensively.
 */
export function turnFiles(parts: TurnPart[], multiMount: boolean) {
  const list = Array.isArray(parts) ? parts : [];
  const prefix = multiMount || list.length > 1;
  const files: TurnFile[] = list.flatMap((p) =>
    (Array.isArray(p.files) ? p.files : []).map((f) => ({ ...f, adds: f.adds ?? 0, dels: f.dels ?? 0, ...(prefix ? { path: `${p.mount}/${f.path}` } : {}) })),
  );
  const own = files.filter((f) => !f.incoming);
  const counted = own.length ? own : files;
  return {
    files,
    own,
    incoming: files.length - own.length,
    counted,
    adds: counted.reduce((a, f) => a + f.adds, 0),
    dels: counted.reduce((a, f) => a + f.dels, 0),
    /** Files the entry left out, counted only beside files of its own. */
    more: own.length ? list.reduce((a, p) => a + (p.more ?? 0), 0) : 0,
  };
}

/** The turns to review that are not seen yet; turns before `from` (a time) count as seen. */
export function unseenTurns(turns: Turn[], seen: ReadonlySet<number>, from = 0): Turn[] {
  return turns.filter((t) => t.reviewable && !seen.has(t.seq) && t.ts >= from);
}

/**
 * How many turns of a session `user` has left to read, straight from its log: the count of `unseenTurns` without building the
 * session's transcript, for the sessions that are only listed.
 */
export function unreadTurns(events: readonly SessionEvent[], user: string, from = 0): number {
  const written = events.filter((e) => {
    if (e.kind !== "turn_changes" || e.ts < from) return false;
    const d = (e.data ?? {}) as { parts?: TurnPart[]; outside?: boolean };
    return !d.outside && turnFiles(d.parts ?? [], false).own.length > 0;
  });
  if (!written.length) return 0;
  const seen = foldTurnsSeen(events as SessionEvent[], user);
  return written.filter((e) => !seen.has(e.seq)).length;
}

/** Where the review opens: the first turn not seen yet, else the last turn, else what the default branch lacks. */
export function defaultTarget(turns: Turn[], seen: ReadonlySet<number>, from = 0): ReviewTarget {
  const first = unseenTurns(turns, seen, from)[0] ?? turns.filter((t) => t.reviewable).at(-1);
  return first ? { scope: "turn", seq: first.seq } : { scope: "pending" };
}

/** For each file, the numbers of the turns that wrote it; `capped` when some turn listed only part of its files. */
export function turnsByFile(turns: Turn[]): { byFile: Map<string, number[]>; capped: boolean } {
  const byFile = new Map<string, number[]>();
  let capped = false;
  for (const t of turns) {
    if (!t.reviewable || t.n === undefined) continue;
    if (t.more) capped = true;
    for (const f of t.files) if (!f.incoming) byFile.set(f.path, [...(byFile.get(f.path) ?? []), t.n]);
  }
  return { byFile, capped };
}

/**
 * Where turn `seq` stands for the review's line: its number among the turns that answered a prompt (`index`, -1 for a change
 * outside one, which sits between its neighbours), the previous and next of those, and the next one to read (`unread`):
 * after this one, else the first before it, never this one.
 */
export function turnNav(turns: Turn[], seq: number | undefined, unread: ReadonlySet<number>) {
  const numbered = turns.filter((t) => t.n !== undefined);
  const at = seq ?? 0;
  const index = numbered.findIndex((t) => t.seq === seq);
  const prev = (index >= 0 ? numbered[index - 1] : numbered.filter((t) => t.seq < at).at(-1))?.seq;
  const next = (index >= 0 ? numbered[index + 1] : numbered.find((t) => t.seq > at))?.seq;
  const toRead = numbered.filter((t) => unread.has(t.seq) && t.seq !== seq);
  const nextUnread = (toRead.find((t) => t.seq > at) ?? toRead[0])?.seq;
  return { current: turns.find((t) => t.seq === seq), index, total: numbered.length, prev, next, nextUnread };
}

/** What the Code tab says: the turns left to read, else the session's totals. */
export function reviewEntry(o: { unread: number; reviewer: boolean; adds: number; dels: number }): { kind: "unread"; count: number } | { kind: "changes"; adds: number; dels: number } {
  return o.unread > 0 && !o.reviewer ? { kind: "unread", count: o.unread } : { kind: "changes", adds: o.adds, dels: o.dels };
}

/**
 * What the Code tab opens on: the first turn to read when there are some ("unread"), unless it was left on one of them; else where it was
 * left ("keep"); else what the default branch lacks ("changes").
 */
export function codeTarget(o: { unread: number[]; reviewer: boolean; left?: { scope: string; seq?: number } }): "unread" | "keep" | "changes" {
  const reading = o.left?.scope === "turn" && o.left.seq !== undefined && o.unread.includes(o.left.seq);
  if (o.unread.length && !o.reviewer && !reading) return "unread";
  return o.left ? "keep" : "changes";
}

/**
 * Whether Maalem opens the Review by itself, on the first turn to read, when the agent hands back (turn-by-turn review).
 * `liveTurn`: the last turn that arrived while the page was open (never one replayed at load); `offeredUpTo`: the last one
 * already offered or passed over, per session and per browser. "open"; "skip": pass over it for good (only the pastille shows);
 * "wait": the person is away from the window or writing in the composer, ask again when they come back or the field empties;
 * "none": nothing to decide yet.
 */
export function offerReview(o: {
  liveTurn: number;
  offeredUpTo: number;
  state: string;
  queued: number;
  inboxPending: number;
  reviewer: boolean;
  /** The prompt of that turn was sent by another person. */
  byOther: boolean;
  /** The person's setting `review.autoOpen`. */
  enabled: boolean;
  /** The turn that just ended is one this person has to read (not only an older one passed over before). */
  liveToRead: boolean;
  mobile: boolean;
  /** The session's page is the one shown. */
  onScreen: boolean;
  /** The pane is closed: opening takes nothing from the person. */
  paneFree: boolean;
  typing: boolean;
  /** The window is visible and has the focus. */
  visible: boolean;
}): "open" | "skip" | "wait" | "none" {
  if (o.liveTurn <= o.offeredUpTo) return "none";
  if (o.state === "failed") return "skip";
  if (o.state !== "idle" || o.queued > 0 || o.inboxPending > 0) return "none"; // not handed back yet: more may come
  if (o.reviewer || o.byOther || !o.enabled || !o.liveToRead) return "skip";
  if (o.mobile || !o.onScreen || !o.paneFree) return "skip";
  return o.visible && !o.typing ? "open" : "wait"; // writing to the agent: wait until it is sent (a new turn starts) or emptied
}

/** The turn tags of a file in the Review's tree: all when they fit, else `max` of them around the turn shown, or the tag nearest to it (the last ones without one). */
export function tagsAround(list: number[], current: number | undefined, max = 5): { shown: number[]; hidden: number } {
  if (list.length <= max) return { shown: list, hidden: 0 };
  // centred on the turn shown, or on the tag nearest to it when it did not write this file; the last ones without a turn shown
  let at = list.length - 1;
  if (current !== undefined) at = list.reduce((best, n, i) => (Math.abs(n - current) < Math.abs(list[best]! - current) ? i : best), 0);
  const start = current === undefined ? list.length - max : Math.max(0, Math.min(at - Math.floor(max / 2), list.length - max));
  return { shown: list.slice(start, start + max), hidden: list.length - max };
}
