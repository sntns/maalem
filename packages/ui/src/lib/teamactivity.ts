import { foldAudit, type AuditEntry, type SessionEvent } from "@maalem/protocol";

export interface TeamEntry extends AuditEntry {
  sessionId: string;
  session: string;
}

/** What people did across sessions, newest first; `person` keeps one of them. What agents and rules did is in each session's history. */
export function teamActivity(sessions: { id: string; title: string }[], events: Record<string, SessionEvent[] | undefined>, name: (id: string) => string, person?: string, limit = 50): TeamEntry[] {
  return sessions
    .flatMap((s) => foldAudit(events[s.id] ?? [], name).map((e) => ({ ...e, sessionId: s.id, session: s.title })))
    .filter((e) => e.actor.kind === "user" && (!person || e.actor.id === person))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, limit);
}
