/**
 * Messages between sessions (MCP `send_message`): when one is delivered without the person, and the shared thread read
 * back from the sessions' event logs. Pure: the daemon decides with `decideDelivery`, the UI draws `foldThread`.
 */

/** `approve`: every message waits for a person; `linked`: delivered at once between linked sessions; `auto`: always delivered. */
export type DeliveryMode = "approve" | "linked" | "auto";
export const DELIVERY_MODES: readonly DeliveryMode[] = ["approve", "linked", "auto"];

/** Messages in a row between agents with no person in between; the next one waits (two agents answering each other forever). */
export const MAX_PEER_HOPS = 10;
/** Messages one session sends in one turn without a person; the next ones wait (one agent writing to many). */
export const MAX_AUTO_PER_TURN = 3;

/** Why a message waits for a person. */
export type HeldReason = "mode" | "loop" | "fanout";

interface Ev {
  kind: string;
  ts: number;
  data: unknown;
}

const STRICTNESS: Record<DeliveryMode, number> = { approve: 2, linked: 1, auto: 0 };

/** The two ends' settings disagree (two workspaces): the stricter one applies. */
export const stricterMode = (a: DeliveryMode, b: DeliveryMode): DeliveryMode => (STRICTNESS[a] >= STRICTNESS[b] ? a : b);

/** Where a prompt came from, when not from a person: messages of other sessions, and how far the chain went. */
export interface PeerOrigin {
  kind: "peer";
  messages: { id: string; from: string }[];
  hop: number;
}

const peerOrigin = (d: unknown): PeerOrigin | undefined => {
  const o = d && typeof d === "object" ? (d as { origin?: unknown }).origin : undefined;
  if (!o || typeof o !== "object") return undefined;
  const { kind, hop, messages } = o as { kind?: unknown; hop?: unknown; messages?: unknown };
  if (kind !== "peer" || typeof hop !== "number" || !Number.isFinite(hop)) return undefined;
  const list = Array.isArray(messages) ? messages : [];
  return {
    kind: "peer",
    hop,
    messages: list.filter((x): x is { id: string; from: string } => !!x && typeof (x as { id?: unknown }).id === "string").map((x) => ({ id: x.id, from: String(x.from ?? "") })),
  };
};

/** A message from another machine names its sender "title · machine": the two, for the thread to show apart. */
export function farSender(label: string): { title: string; machine: string } {
  const at = label.lastIndexOf(" · ");
  return at < 0 ? { title: label, machine: "" } : { title: label.slice(0, at), machine: label.slice(at + 3) };
}

const HELD: readonly HeldReason[] = ["mode", "loop", "fanout"];
/** A held message whose reason is unknown waits as for the setting. */
const heldReason = (v: unknown): HeldReason | undefined => (v === undefined || v === null || v === "" ? undefined : HELD.includes(v as HeldReason) ? (v as HeldReason) : "mode");

/**
 * How many messages between agents led to the session's current turn: 0 when a person started it, the batch's hop when
 * messages did, the prompt's own hop when another session's agent wrote it (`by` = `agent:<id>`: never a person, so the chain goes on);
 * a prompt from none of them (a notice of Maalem) keeps the previous hop, so it cannot reset a chain.
 */
export function turnHop(events: Ev[]): number {
  let hop = 0;
  for (const e of events) {
    if (e.kind !== "user_prompt") continue;
    const d = e.data && typeof e.data === "object" ? (e.data as { by?: unknown; hop?: unknown }) : null;
    const origin = peerOrigin(d);
    if (typeof d?.by === "string" && d.by.startsWith("agent:")) hop = typeof d.hop === "number" && Number.isFinite(d.hop) ? d.hop : hop + 1;
    else if (typeof d?.by === "string" && d.by) hop = 0;
    else if (origin) hop = origin.hop;
  }
  return hop;
}

/** Messages the session sent without a person since its last prompt (held ones wait for one, so they do not count). */
export function sentThisTurn(events: Ev[]): number {
  let n = 0;
  for (const e of events) {
    if (e.kind === "user_prompt") n = 0;
    else if (e.kind === "message_sent" && !heldReason((e.data as { held?: unknown } | null)?.held)) n++;
  }
  return n;
}

export interface DeliveryInput {
  /** Already the stricter of both ends' settings. */
  mode: DeliveryMode;
  /** A person linked the two sessions. */
  linked: boolean;
  sameWorkspace: boolean;
  /** This message's hop: the sender's turn hop + 1. */
  hop: number;
  /** Messages the sender already sent this turn. */
  sentThisTurn: number;
  /** One end is the other's parent or descendant (sub-sessions). */
  family?: boolean;
  /** The sender acts without asking, by a person's grant (`Session.unattended`). */
  senderUnattended?: boolean;
}

export type DeliveryDecision = { deliver: true } | { deliver: false; held: HeldReason };

/** Whether a message goes at once or waits for a person, and why. */
export function decideDelivery(i: DeliveryInput): DeliveryDecision {
  // an unattended session and its own sub-sessions talk directly in their workspace; everything else keeps the setting
  const direct = i.family === true && i.senderUnattended === true && i.sameWorkspace;
  if (!direct && i.mode === "approve") return { deliver: false, held: "mode" };
  if (!direct && i.mode === "linked" && !(i.linked && i.sameWorkspace)) return { deliver: false, held: "mode" };
  if (i.hop > MAX_PEER_HOPS) return { deliver: false, held: "loop" };
  if (i.sentThisTurn >= MAX_AUTO_PER_TURN) return { deliver: false, held: "fanout" };
  return { deliver: true };
}

/** `held`: waits for a person; `approved`: a person let it go, not delivered yet; `delivered`: in the receiver's inbox; `read`: its agent took it. */
export type ThreadStatus = "held" | "approved" | "rejected" | "delivered" | "read";

export interface ThreadMessage {
  id: string;
  from: string;
  fromTitle?: string;
  fromWorkspace?: string;
  to: string;
  toTitle?: string;
  toWorkspace?: string;
  text: string;
  /** When it was sent (or received, when only the receiver's log is known). */
  ts: number;
  hop: number;
  status: ThreadStatus;
  /** Why it waited for a person; kept once it went on (`status` says where it is). */
  held?: HeldReason;
  decidedBy?: string;
}

/** One session's log, with what the page knows of it. */
export interface ThreadSource {
  session: { id: string; title?: string };
  events: Ev[];
}

const RANK: Record<ThreadStatus, number> = { held: 0, approved: 1, rejected: 1, delivered: 2, read: 3 };
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/**
 * The shared thread: every message the given sessions sent or received, once each, in time order. A message is seen
 * from the sender's log (`message_sent`, `handoff_decided`) and the receiver's (`message_received`, the prompt that
 * took it); either alone is enough, since a page may not see the other workspace. Events from before the thread
 * (no `id`) are left out.
 */
export function foldThread(sources: ThreadSource[]): ThreadMessage[] {
  const byId = new Map<string, ThreadMessage>();
  const raise = (m: ThreadMessage, s: ThreadStatus) => {
    if (RANK[s] > RANK[m.status]) m.status = s;
  };
  const decisions: { id: string; approve: boolean; by?: string }[] = [];
  const reads: string[] = [];

  for (const { session, events } of sources) {
    for (const e of events) {
      const d = (e.data && typeof e.data === "object" ? e.data : {}) as Record<string, unknown>;
      if (e.kind === "message_sent") {
        const id = str(d.id);
        if (!id) continue;
        const m = byId.get(id);
        const held = heldReason(d.held);
        const sent: ThreadMessage = {
          id,
          from: session.id,
          fromTitle: session.title,
          to: str(d.to) ?? "",
          toTitle: str(d.toTitle),
          toWorkspace: str(d.toWorkspace),
          text: typeof d.text === "string" ? d.text : "",
          ts: e.ts,
          hop: typeof d.hop === "number" ? d.hop : 0,
          status: held ? "held" : "delivered",
          ...(held ? { held } : {}),
        };
        if (!m) byId.set(id, sent);
        else {
          // The receiver's entry came first: the sender's side knows when it was sent and why it waited.
          Object.assign(m, { ts: sent.ts, hop: m.hop || sent.hop, from: sent.from, fromTitle: sent.fromTitle ?? m.fromTitle, toTitle: m.toTitle ?? sent.toTitle, toWorkspace: sent.toWorkspace ?? m.toWorkspace });
          if (held) m.held = held;
        }
      } else if (e.kind === "message_received") {
        const id = str(d.id);
        if (!id) continue;
        const m = byId.get(id);
        if (m) {
          raise(m, "delivered");
          // what reached the receiver: a person may have edited it before approving
          if (typeof d.text === "string") m.text = d.text;
          m.fromWorkspace ??= str(d.fromWorkspace);
          m.toTitle ??= session.title;
          if (str(d.approvedBy)) m.decidedBy ??= str(d.approvedBy);
        } else {
          byId.set(id, {
            id,
            from: str(d.from) ?? "",
            fromTitle: str(d.fromTitle),
            fromWorkspace: str(d.fromWorkspace),
            to: session.id,
            toTitle: session.title,
            text: typeof d.text === "string" ? d.text : "",
            ts: e.ts,
            hop: typeof d.hop === "number" ? d.hop : 0,
            status: "delivered",
            ...(str(d.approvedBy) ? { decidedBy: str(d.approvedBy) } : {}),
          });
        }
      } else if (e.kind === "handoff_decided") {
        const id = str(d.handoffId);
        if (id) decisions.push({ id, approve: d.decision === "approve", by: str(d.by) });
      } else if (e.kind === "user_prompt") {
        for (const x of peerOrigin(d)?.messages ?? []) reads.push(x.id);
      }
    }
  }
  for (const x of decisions) {
    const m = byId.get(x.id);
    if (!m) continue;
    if (x.by) m.decidedBy = x.by;
    raise(m, x.approve ? "approved" : "rejected");
  }
  for (const id of reads) {
    const m = byId.get(id);
    if (m) raise(m, "read");
  }
  return [...byId.values()].sort((a, b) => a.ts - b.ts);
}
