import { foldTurnsSeen, forbidden, invalid, notFound } from "@maalem/protocol";
import { randomUUID } from "node:crypto";
import type { ClientMessage, CommentStatus, ReviewComment, UserInfo } from "@maalem/protocol";
import { can } from "./auth.js";
import { formatReview, formatReviewerPrompt } from "./review.js";

/** What the review rules need of a session (the real `Session` fits). */
export interface ReviewTarget {
  id: string;
  title: string;
  state: string;
  reviewOf?: string | undefined;
  /** The session's log (read only). */
  events: readonly { seq: number; kind: string; data: unknown }[];
  diff(scope?: "pending" | "all"): Promise<{ mount: string; diff: string }[]>;
  note(kind: "review_comment" | "review_comment_deleted" | "review_comment_status" | "review_requested" | "turns_seen", data: Record<string, unknown>): void;
  prompt(text: string, onAccepted?: () => void, by?: string): Promise<void>;
}

/** A reviewer session: an agent that only proposes comments (`review_comment` tool). */
export interface Reviewer {
  id: string;
  state: string;
  setConfigOption(configId: string, value: string): Promise<void>;
  note(kind: "error", data: { message: string }): void;
  prompt(text: string, onAccepted?: () => void, by?: string): Promise<void>;
}

export interface ReviewDeps<S extends ReviewTarget, R extends Reviewer> {
  comments: {
    list(sessionId: string): ReviewComment[];
    insert(c: ReviewComment): void;
    delete(sessionId: string, id: string): void;
    setStatus(sessionId: string, ids: string[], status: CommentStatus): number;
  };
  /** The comments of a session changed: tell the pages. */
  commentsChanged(sessionId: string): void;
  /** The agent provider, if it is loaded (its availability is checked before a reviewer starts). */
  provider(agent: string): { label: string; availability?(): Promise<{ ok: true } | { ok: false; reason: string }> } | undefined;
  defaultAgent: string;
  /** Starts the reviewer session for `target` (worktrees shared, comments only proposed), titled `title`, and shows it to the pages. */
  startReviewer(target: S, agent: string, me: UserInfo, title: string): Promise<R>;
  now?(): number;
  newId?(): string;
}

/** From when a person's turns count as unread: not before the turn-by-turn review began, nor before the account. */
export const turnsSeenFrom = (began: number, user: { createdAt: number }) => Math.max(began, user.createdAt);

const busy = (s: { state: string }) => s.state === "working" || s.state === "waiting-approval";

/**
 * The review rules: who may comment on, delete and resolve comments, when review comments may be sent to the agent (and only
 * counted as sent once it accepted the prompt), and when an agent may be asked to review (nothing to review, busy, unavailable).
 * Every human action is also an event on the session, for the audit.
 */
export class ReviewService<S extends ReviewTarget, R extends Reviewer> {
  constructor(private readonly d: ReviewDeps<S, R>) {}

  /**
   * The person read these turns (`seen`), or wants to read them again. Only turns of this session that answered a prompt
   * count (`turn_changes` not `outside`), and only those whose state changes for this person: nothing changing writes nothing.
   */
  markTurnsSeen(s: S, me: UserInfo, seqs: number[], seen: boolean): void {
    if (s.reviewOf) throw forbidden("a reviewer agent's session has no turns to read");
    const turns = new Set(s.events.filter((e) => e.kind === "turn_changes" && !(e.data as { outside?: boolean } | null)?.outside).map((e) => e.seq));
    const already = foldTurnsSeen(s.events, me.id);
    const changed = [...new Set(seqs)].filter((q) => turns.has(q) && already.has(q) !== seen);
    if (!changed.length) return;
    s.note("turns_seen", { seqs: changed, by: me.id, ...(seen ? {} : { seen: false }) });
  }

  add(s: S, me: UserInfo, m: Extract<ClientMessage, { t: "comment_add" }>): void {
    if (m.turn !== undefined && !s.events.some((e) => e.seq === m.turn && e.kind === "turn_changes")) throw invalid("not a turn of this session");
    const turn = m.turn !== undefined ? { turn: m.turn } : {};
    this.d.comments.insert({
      id: (this.d.newId ?? randomUUID)(), session: s.id, path: m.path, side: m.side, line: m.line, lineText: m.lineText,
      text: m.text, status: "open", createdAt: (this.d.now ?? Date.now)(), author: me.id, ...turn,
    });
    this.d.commentsChanged(s.id);
    s.note("review_comment", { path: m.path, line: m.line, side: m.side, text: m.text.slice(0, 500), by: me.id, ...turn });
  }

  remove(s: S, me: UserInfo, id: string): void {
    const c = this.d.comments.list(s.id).find((x) => x.id === id);
    // an agent's proposal is the human's to discard; a person's comment only its author's (or an admin's)
    if (c && !c.author?.startsWith("agent:") && !can.deleteComment(me, c.author)) throw forbidden("only the author of a comment (or an admin) can delete it");
    this.d.comments.delete(s.id, id);
    this.d.commentsChanged(s.id);
    s.note("review_comment_deleted", { path: c?.path, line: c?.line, by: me.id });
  }

  setStatus(s: S, me: UserInfo, id: string, status: CommentStatus): void {
    const c = this.d.comments.list(s.id).find((x) => x.id === id);
    if (!c) throw notFound("unknown comment");
    const from = c.status; // before the write: the audit says what it was
    this.d.comments.setStatus(s.id, [id], status);
    this.d.commentsChanged(s.id);
    s.note("review_comment_status", { path: c.path, line: c.line, from, status, by: me.id, ...(c.author?.startsWith("agent:") ? { proposed: true } : {}) });
  }

  /**
   * Sends the open comments (and a general remark) to the agent. Agent-written proposals stay out until a person accepted them
   * (their status is `proposed`, not `open`). Resolves when the prompt was handed over; the comments become `sent` only then.
   */
  send(s: S, me: UserInfo, general?: string): Promise<void> {
    const open = this.d.comments.list(s.id).filter((c) => c.status === "open");
    if (!open.length && !general?.trim()) throw new Error("no open review comment to send");
    if (busy(s)) throw new Error("the agent is busy: send the review when the turn ends");
    const ids = open.map((c) => c.id);
    return s.prompt(formatReview(open, general, turnRequests(s.events)), () => {
      this.d.comments.setStatus(s.id, ids, "sent");
      this.d.commentsChanged(s.id);
    }, me.id);
  }

  /** Asks an agent to review a session's change; returns the reviewer once it has its instructions. */
  async startReview(s: S, me: UserInfo, o: { agent?: string | undefined; model?: string | undefined }): Promise<R> {
    if (s.reviewOf) throw new Error("a reviewer session cannot be reviewed");
    if (busy(s)) throw new Error("the agent is busy: ask for a review when the turn ends");
    const agent = o.agent ?? this.d.defaultAgent;
    const provider = this.d.provider(agent);
    if (!provider) throw new Error(`unknown agent "${agent}" (is its extension enabled?)`);
    const av = await provider.availability?.();
    if (av && !av.ok) throw new Error(`${provider.label} is not available: ${av.reason}`);
    // what is left to land; once everything has, the whole session can still be read again
    const left = await s.diff();
    const parts = left.some((p) => p.diff.trim()) ? left : await s.diff("all");
    if (!parts.some((p) => p.diff.trim())) throw new Error("there is nothing to review yet: the session has no change");
    const reviewer = await this.d.startReviewer(s, agent, me, `Relecture : ${s.title}`.slice(0, 80));
    s.note("review_requested", { by: me.id, reviewer: reviewer.id, agent });
    if (reviewer.state !== "idle") return reviewer;
    if (o.model) await reviewer.setConfigOption("model", o.model).catch((e) => reviewer.note("error", { message: `could not select the model "${o.model}": ${e instanceof Error ? e.message : String(e)}` }));
    await reviewer.prompt(formatReviewerPrompt(parts, s.title), undefined, me.id);
    return reviewer;
  }
}

/** For each turn (`turn_changes` seq), the request it answered: the last prompt before it (a deleted line is named by it). */
export function turnRequests(events: ReviewTarget["events"]): Map<number, string> {
  const out = new Map<number, string>();
  let last: string | undefined;
  for (const e of events) {
    if (e.kind === "user_prompt") last = (e.data as { text?: unknown } | null)?.text as string | undefined;
    // a change outside a prompt answered none: its deleted lines are "of the previous version"
    else if (e.kind === "turn_changes" && typeof last === "string" && !(e.data as { outside?: boolean } | null)?.outside) out.set(e.seq, last);
  }
  return out;
}
