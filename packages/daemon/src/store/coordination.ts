import { DECIDED_SHOWN, type ContractVersion, type HandoffInfo, type HandoffKind, type HandoffStatus } from "@maalem/protocol";
import { Repo, toParams } from "./shared.js";

/** Shared contracts, handoffs between sessions and the inbox of messages waiting for a session. */
type HandoffRow = {
  id: string; task_id: string | null; workspace_id: string | null; kind: HandoffKind; from_session: string; from_remote: string | null; to_session: string | null; text: string; summary: string;
  base_version: number | null; status: HandoffStatus; reason: string | null; created_at: number; decided_at: number | null; decided_by: string | null;
  outcome: "executed" | "failed" | null; result: string | null;
};

export interface InboxItem {
  id: string;
  text: string;
  source: string;
  /** A message of another session: its id in the shared thread and its hop. */
  messageId?: string;
  hop?: number;
}

export class CoordinationRepo extends Repo {
  // ---- coordination
  contractVersions(taskId: string): ContractVersion[] {
    return (this.db.query("SELECT version, content, author, summary, created_at FROM contracts WHERE task_id = $t ORDER BY version").all({ $t: taskId }) as {
      version: number; content: string; author: string; summary: string; created_at: number;
    }[]).map((r) => ({ version: r.version, content: r.content, author: r.author, summary: r.summary, createdAt: r.created_at }));
  }

  /** Appends a version (never rewrites history) and returns it. */
  addContractVersion(taskId: string, content: string, author: string, summary: string): ContractVersion {
    return this.db.transaction(() => {
      const last = (this.db.query("SELECT COALESCE(MAX(version), 0) AS v FROM contracts WHERE task_id = $t").get({ $t: taskId }) as { v: number }).v;
      const v: ContractVersion = { version: last + 1, content, author, summary, createdAt: Date.now() };
      this.db.query("INSERT INTO contracts (task_id, version, content, author, summary, created_at) VALUES ($t, $version, $content, $author, $summary, $createdAt)").run(
        toParams({ t: taskId, ...v }),
      );
      return v;
    })();
  }

  /** `key`: an agent request's idempotency key (one pending request per session and key: a second one is refused). */
  insertHandoff(h: HandoffInfo, key?: string): void {
    this.db
      .query(
        `INSERT INTO handoffs (id, task_id, workspace_id, kind, from_session, from_remote, to_session, text, summary, base_version, status, created_at, action_key)
         VALUES ($id, $taskId, $workspaceId, $kind, $from, $fromRemote, $to, $text, $summary, $baseVersion, $status, $createdAt, $key)`,
      )
      // `<session>@<daemon>` is a sender on another machine: the row hangs on the receiving session (see the migration)
      .run(toParams({ taskId: null, workspaceId: null, to: null, baseVersion: null, ...h, ...(h.from.includes("@") ? { from: h.to!, fromRemote: h.from } : { fromRemote: null }), outcome: undefined, result: undefined, key: key ?? null }));
  }

  /** The pending agent request this session made with this key. */
  pendingActionByKey(fromSession: string, key: string): HandoffInfo | undefined {
    const r = this.db.query("SELECT * FROM handoffs WHERE from_session = $s AND action_key = $k AND status = 'pending'").get({ $s: fromSession, $k: key }) as HandoffRow | null;
    return r ? this.toHandoff(r) : undefined;
  }

  /** What came of an approved agent request (written once). */
  setOutcome(id: string, outcome: "executed" | "failed", result: string): void {
    this.db.query("UPDATE handoffs SET outcome = $o, result = $r WHERE id = $id AND outcome IS NULL").run({ $o: outcome, $r: result.slice(0, 2000), $id: id });
  }

  /** Approved agent requests that never ran (the daemon stopped first): failed, never run again. Returns their ids. */
  abandonUnfinishedActions(reason: string): string[] {
    const ids = (this.db.query("SELECT id FROM handoffs WHERE kind = 'action' AND status = 'approved' AND outcome IS NULL").all() as { id: string }[]).map((r) => r.id);
    for (const id of ids) this.setOutcome(id, "failed", reason);
    return ids;
  }

  getHandoff(id: string): HandoffInfo | undefined {
    const r = this.db.query("SELECT * FROM handoffs WHERE id = $id").get({ $id: id }) as HandoffRow | null;
    return r ? this.toHandoff(r) : undefined;
  }

  private toHandoff(r: HandoffRow): HandoffInfo {
    return {
      id: r.id, kind: r.kind, from: r.from_remote ?? r.from_session,
      ...(r.task_id ? { taskId: r.task_id } : {}), ...(r.workspace_id ? { workspaceId: r.workspace_id } : {}), text: r.text, summary: r.summary, status: r.status, createdAt: r.created_at,
      ...(r.to_session ? { to: r.to_session } : {}),
      ...(r.base_version != null ? { baseVersion: r.base_version } : {}),
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.decided_at != null ? { decidedAt: r.decided_at } : {}),
      ...(r.decided_by ? { decidedBy: r.decided_by } : {}),
      ...(r.outcome ? { outcome: r.outcome } : {}),
      ...(r.result ? { result: r.result } : {}),
    };
  }

  /** Pending ones, plus the most recent decided ones of each workspace and kind (the UI shows a short history; contracts must not push the messages out).
   * Pushed on every change: a decided contract older than those its task's page shows comes without its text (up to 100 000 characters). */
  listHandoffs(): HandoffInfo[] {
    const rows = this.db
      .query(
        `SELECT * FROM handoffs WHERE status = 'pending'
         UNION ALL SELECT * FROM handoffs WHERE id IN (
           SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY workspace_id, kind ORDER BY decided_at DESC) AS n FROM handoffs WHERE status != 'pending') WHERE n <= 100)
         ORDER BY created_at`,
      )
      .all() as HandoffRow[];
    const newer = new Map<string | null, number>();
    return rows
      .reverse()
      .map((r) => {
        if (r.kind === "message" || r.status === "pending") return this.toHandoff(r);
        const n = newer.get(r.task_id) ?? 0;
        newer.set(r.task_id, n + 1);
        return this.toHandoff(r.kind === "contract" && n >= DECIDED_SHOWN ? { ...r, text: "" } : r);
      })
      .reverse();
  }

  /** Only those that wait for a person (what a watching page is told). */
  pendingHandoffs(): HandoffInfo[] {
    return (this.db.query("SELECT * FROM handoffs WHERE status = 'pending' ORDER BY created_at").all() as HandoffRow[]).map((r) => this.toHandoff(r));
  }

  pendingHandoffCount(fromSession: string): number {
    return (this.db.query("SELECT COUNT(*) AS n FROM handoffs WHERE COALESCE(from_remote, from_session) = $s AND status = 'pending'").get({ $s: fromSession }) as { n: number }).n;
  }

  /** Only a pending handoff can be decided, exactly once. Returns false if it already was. */
  decideHandoff(id: string, status: "approved" | "rejected", text: string | undefined, reason: string | undefined, by?: string): boolean {
    return (
      this.db
        .query("UPDATE handoffs SET status = $status, text = COALESCE($text, text), reason = $reason, decided_at = $at, decided_by = $by WHERE id = $id AND status = 'pending'")
        .run({ $status: status, $text: text ?? null, $reason: reason ?? null, $at: Date.now(), $id: id, $by: by ?? null }).changes === 1
    );
  }

  /** `peer`: the item is a message of another session (its id in the thread, its hop for the loop guard). */
  addInbox(id: string, sessionId: string, text: string, source: string, peer?: { messageId: string; hop: number }): void {
    this.db
      .query("INSERT INTO inbox (id, session_id, text, source, created_at, message_id, hop) VALUES ($id, $s, $text, $source, $at, $m, $hop)")
      .run({ $id: id, $s: sessionId, $text: text, $source: source, $at: Date.now(), $m: peer?.messageId ?? null, $hop: peer?.hop ?? null });
  }

  pendingInbox(sessionId: string): InboxItem[] {
    const rows = this.db.query("SELECT id, text, source, message_id, hop FROM inbox WHERE session_id = $s AND delivered_at IS NULL ORDER BY created_at, rowid").all({ $s: sessionId }) as {
      id: string; text: string; source: string; message_id: string | null; hop: number | null;
    }[];
    return rows.map((r) => ({ id: r.id, text: r.text, source: r.source, ...(r.message_id ? { messageId: r.message_id, hop: r.hop ?? 0 } : {}) }));
  }

  markInboxDelivered(ids: string[]): void {
    this.db.transaction(() => {
      for (const id of ids) this.db.query("UPDATE inbox SET delivered_at = $at WHERE id = $id").run({ $at: Date.now(), $id: id });
    })();
  }
}
