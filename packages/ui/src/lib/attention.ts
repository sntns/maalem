import { t } from "@/i18n";
import type { BackgroundTask, HandoffInfo, PendingAsk, SessionSummary } from "@maalem/protocol";
import { sessionTree } from "./sessiontree";

/** Why a session needs the human, most urgent first. */
export type AttentionKind = "approval" | "error" | "pull" | "handoff" | "done";

export interface AttentionItem {
  sessionId: string;
  kind: AttentionKind;
  title: string;
  /** How many things of this kind (approvals, handoffs). */
  count: number;
  /** The question waiting for an answer (kind `approval`). */
  ask?: PendingAsk;
  /** When it started needing attention (ms), to sort within a kind. */
  since: number;
}

const ORDER: Record<AttentionKind, number> = { approval: 0, error: 1, pull: 2, handoff: 3, done: 4 };

export interface AttentionInput {
  sessions: SessionSummary[];
  handoffs: HandoffInfo[];
  /** Time (ms) the last turn of each session ended. */
  lastTurnEnd: Record<string, number>;
  /** When the human last looked at each session (ms). */
  seenAt: Record<string, number>;
  /** When the human last had this window in front of them: the default for sessions never looked at. */
  lastVisit: number;
}

/** The session a proposal waits under: the one that made it, or the one it is for when it comes from another machine (`<session>@<daemon>`). */
export const waitsUnder = (h: Pick<HandoffInfo, "from" | "to">): string => (h.from.includes("@") ? (h.to ?? "") : h.from);

type Doing = Pick<SessionSummary, "state" | "ownTurn" | "background">;

/** Is the agent at work? Also in a turn it took by itself, which the state does not say. */
export const atWork = (s: Doing): boolean => s.state === "working" || s.state === "starting" || (s.state === "idle" && !!s.ownTurn);

/** What an agent that handed the turn back still waits for: it goes on by itself when that is over, so it is not done. */
export const awaited = (s: Doing): BackgroundTask[] => (s.state === "idle" && !s.ownTurn ? (s.background ?? []).filter((b) => b.returns) : []);

/** "Waits: CI checks (+ 1)": empty when it waits for nothing. */
export function awaitedSaid(s: Doing): string {
  const [first, ...more] = awaited(s);
  if (!first) return "";
  const what = first.label || t(`sessionNow.background.${first.kind}`);
  return t("sessionNow.awaits", { what: more.length ? `${what} (+ ${more.length})` : what });
}

/**
 * What waits on the human, one item per session (the most urgent reason wins), most urgent first.
 * Nothing here is stored: it is a view of session state, so it clears by itself as the human acts.
 */
export function attentionItems(i: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const s of i.sessions) {
    if (s.state === "closed") continue;
    const pendingHandoffs = i.handoffs.filter((h) => h.status === "pending" && waitsUnder(h) === s.id);
    const turnEnd = i.lastTurnEnd[s.id] ?? 0;
    const unseen = turnEnd > (i.seenAt[s.id] ?? i.lastVisit);
    if (s.pendingApprovals > 0 || s.state === "waiting-approval") items.push({ sessionId: s.id, kind: "approval", title: s.title, count: Math.max(1, s.pendingApprovals), ...(s.ask ? { ask: s.ask } : {}), since: turnEnd || s.createdAt });
    else if (s.state === "failed") items.push({ sessionId: s.id, kind: "error", title: s.title, count: 1, since: turnEnd || s.createdAt });
    else if (s.pullRequests?.some((p) => p.stopped)) items.push({ sessionId: s.id, kind: "pull", title: s.title, count: 1, since: turnEnd || s.createdAt });
    else if (pendingHandoffs.length) items.push({ sessionId: s.id, kind: "handoff", title: s.title, count: pendingHandoffs.length, since: Math.min(...pendingHandoffs.map((h) => h.createdAt)) });
    else if (unseen && (s.state === "idle" || s.state === "suspended") && !atWork(s) && !awaited(s).length) items.push({ sessionId: s.id, kind: "done", title: s.title, count: 1, since: turnEnd });
  }
  return items.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.since - b.since);
}

/** The proposals and messages held for the person that `items` does not tell: their session is closed, or has a more urgent reason to be there. */
export const heldBesides = (handoffs: HandoffInfo[], items: AttentionItem[]): HandoffInfo[] =>
  handoffs.filter((h) => h.status === "pending" && !items.some((i) => i.kind === "handoff" && i.sessionId === waitsUnder(h)));

/** One thing waiting where the page does not look: on another machine, or in another workspace. */
export interface ElsewhereItem extends AttentionItem {
  daemon: string;
  workspaceId?: string;
  /** "machine · workspace": what is known of it. */
  place: string;
}

export interface Place {
  daemon: string;
  name?: string;
  workspaces: { id: string; name: string }[];
}

/** What every watched daemon says waits, minus the workspace on screen, in one list ordered like the page's own. */
export function elsewhereItems(
  watched: { daemon: string; items: (AttentionItem & { workspaceId?: string })[] }[],
  places: Place[],
  shown: { daemon: string; workspaceId?: string },
): ElsewhereItem[] {
  const all = watched.flatMap(({ daemon, items }) => {
    const at = places.find((p) => p.daemon === daemon);
    return items
      .filter((i) => daemon !== shown.daemon || i.workspaceId !== shown.workspaceId)
      .map((i) => ({ ...i, daemon, place: [at?.name, at?.workspaces.find((w) => w.id === i.workspaceId)?.name].filter(Boolean).join(" · ") }));
  });
  return all.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.since - b.since);
}

/** Something waits on the person that is not on screen: in another session (`shown` = the one on screen), or elsewhere. A turn that ended does not wait. */
export const waitsAway = (here: AttentionItem[], elsewhere: AttentionItem[], shown?: string): boolean => [...here.filter((i) => i.sessionId !== shown), ...elsewhere].some((i) => i.kind !== "done");

/** How many of each kind, most urgent first: the summary of what happened while the person was away. */
export function attentionCounts(items: AttentionItem[]): [AttentionKind, number][] {
  return (Object.keys(ORDER) as AttentionKind[]).map((k): [AttentionKind, number] => [k, items.filter((i) => i.kind === k).length]).filter(([, n]) => n > 0);
}

/** The two answers that can be given from a list, without reading the whole request: once, never "always". */
export function quickAnswers(ask: PendingAsk | undefined): { allow?: string; reject?: string } {
  const of = (kind: string) => ask?.options.find((o) => o.kind === kind)?.optionId;
  const allow = of("allow_once");
  const reject = of("reject_once");
  return { ...(allow ? { allow } : {}), ...(reject ? { reject } : {}) };
}

/** One label per kind, read when used so it follows the language. */
export const ATTENTION_LABEL: Record<AttentionKind, string> = {
  get approval() {
    return t("attention.approval");
  },
  get error() {
    return t("attention.error");
  },
  get pull() {
    return t("attention.pull");
  },
  get handoff() {
    return t("attention.handoff");
  },
  get done() {
    return t("attention.done");
  },
};

/** What a session is at, in words: what it waits on (`item`, its entry in `attentionItems`), else its state. */
export const sessionSaid = (s: SessionSummary, item?: AttentionItem): string => (item ? ATTENTION_LABEL[item.kind] : stateSaid(s));

/** Its state in words, whatever waits on the person. */
export const stateSaid = (s: Doing): string => awaitedSaid(s) || t(`stateBadge.${atWork(s) && s.state !== "starting" ? "working" : s.state}`);

/** The colour a session is drawn with (the left column's dots, palette): what it is doing, or what it waits on. */
export type SessionTone = "waiting" | "error" | "working" | "done" | "idle";

/** The tone of a state alone (the state badge): what the session waits on is not in it. */
export function stateTone(s: Doing): SessionTone {
  const { state } = s;
  if (state === "waiting-approval") return "waiting";
  if (state === "failed") return "error";
  if (atWork(s) || awaited(s).length) return "working"; // it goes on by itself: nothing to do
  return "idle";
}

/** A session's tone; `item` is its entry in `attentionItems`, if it has one. */
export function sessionTone(s: SessionSummary, item?: AttentionItem): SessionTone {
  if (item?.kind === "approval" || item?.kind === "handoff" || item?.kind === "pull" || s.state === "waiting-approval" || s.pendingApprovals > 0) return "waiting";
  if (item?.kind === "error") return "error";
  const tone = stateTone(s);
  return tone === "idle" && item?.kind === "done" ? "done" : tone;
}

/** How each tone is drawn, the only place its colours are chosen: a dot (`dot`) or an icon (`text`). */
export const TONE_CLASS: Record<SessionTone, { dot: string; text: string }> = {
  waiting: { dot: "bg-amber-400", text: "text-amber-300" },
  error: { dot: "bg-red-500", text: "text-red-400" },
  working: { dot: "bg-sky-400", text: "text-sky-400" },
  done: { dot: "bg-emerald-500", text: "text-emerald-400" },
  idle: { dot: "bg-muted-foreground/50", text: "text-muted-foreground" },
};

/** How much goes on in a workspace, for the menu that switches: what waits on the person, the turns ended unseen, the open sessions. */
export interface WorkspaceCounts { waiting: number; done: number; sessions: number }
export function workspaceCounts(sessions: SessionSummary[], items: { kind: AttentionKind }[]): WorkspaceCounts {
  const done = items.filter((i) => i.kind === "done").length;
  return { waiting: items.length - done, done, sessions: railSessions(sessions).length };
}

/** The sessions of the left column: the open ones but reviewers, in the order given; the selected one always. */
export function railSessions(sessions: SessionSummary[], selectedId = ""): SessionSummary[] {
  return sessions.filter((s) => s.id === selectedId || (s.state !== "closed" && !s.reviewOf));
}

/** `depths[i]`: how far `sessions[i]` is indented (a sub-session under its parent, `lib/sessiontree.ts`). */
export type PaletteSection = { key: "attention" | "running" | "others"; sessions: SessionSummary[]; depths: number[] };

/** Lower case, without accents: "Échap" matches "echap". */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * The session palette: what waits on the person first (in the inbox's order), then the sessions at work,
 * then the others in the order given. Closed sessions are left out; `query` filters titles. Empty sections are dropped. Within a
 * section a sub-session comes right under its parent when both are in it (one waiting on the person stays in the first section).
 */
export function paletteSections(sessions: SessionSummary[], items: AttentionItem[], query = ""): PaletteSection[] {
  const q = fold(query.trim());
  const listed = sessions.filter((s) => s.state !== "closed" && fold(s.title).includes(q));
  const byId = new Map(listed.map((s) => [s.id, s]));
  const attention = items.map((i) => byId.get(i.sessionId)).filter((s): s is SessionSummary => !!s);
  const rest = listed.filter((s) => !attention.includes(s));
  const running = rest.filter((s) => stateTone(s) === "working");
  const section = (key: PaletteSection["key"], list: SessionSummary[]): PaletteSection => {
    const rows = sessionTree(list);
    return { key, sessions: rows.map((r) => r.session), depths: rows.map((r) => r.depth) };
  };
  const sections = [section("attention", attention), section("running", running), section("others", rest.filter((s) => !running.includes(s)))];
  return sections.filter((x) => x.sessions.length);
}
