import { farSender, type HandoffInfo, type ThreadMessage } from "@maalem/protocol";

/** A message as the thread draws it; `pending`: a person can still approve or refuse it. */
export interface ThreadEntry extends ThreadMessage {
  pending: boolean;
}

/**
 * What the thread lists (pure, tested): the messages folded from the sessions' logs, plus the pending message proposals the logs
 * do not tell (sent before the thread existed), in time order; `session` keeps only what that session sent or received.
 */
export function threadView(thread: ThreadMessage[], handoffs: HandoffInfo[], session: string): ThreadEntry[] {
  const waiting = new Set(handoffs.filter((h) => h.kind === "message" && h.status === "pending").map((h) => h.id));
  const known = new Set(thread.map((m) => m.id));
  const older: ThreadEntry[] = handoffs
    .filter((h) => h.kind === "message" && h.status === "pending" && !known.has(h.id))
    .map((h) => ({ id: h.id, from: h.from, ...(h.from.includes("@") ? { fromTitle: farSender(h.summary).title, fromWorkspace: farSender(h.summary).machine } : {}), to: h.to ?? "", text: h.text, ts: h.createdAt, hop: 0, status: "held", held: "mode", pending: true }));
  return [...thread.map((m) => ({ ...m, pending: waiting.has(m.id) })), ...older]
    .filter((m) => !session || m.from === session || m.to === session)
    .sort((a, b) => a.ts - b.ts);
}

/** The sessions of the thread, for its filter: each once, by first appearance. */
export function threadPeople(thread: ThreadMessage[]): { id: string; title: string }[] {
  const out = new Map<string, string>();
  for (const m of thread) {
    if (!out.has(m.from)) out.set(m.from, m.fromTitle || m.from);
    if (!out.has(m.to)) out.set(m.to, m.toTitle || m.to);
  }
  return [...out].map(([id, title]) => ({ id, title }));
}
