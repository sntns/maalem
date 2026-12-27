import type { AuditEntry } from "@maalem/protocol";
import { t } from "@/i18n";

/** The sentence of an audit entry: its `audit.<code>` message filled with its params (and the words some params stand for). */
export function auditSentence(e: AuditEntry): string {
  const p = e.params;
  const params: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(p)) if (typeof v === "string" || typeof v === "number") params[k] = v;
  params.name = e.actor.kind === "user" ? String(p.name ?? "") : t(`audit.actor.${e.actor.kind === "agent" ? "agent" : "system"}`);
  if ("title" in p) params.title = String(p.title || "") || t("audit.anAction");
  if (p.scope === "week" || p.scope === "session") params.scope = t(`audit.scope.${p.scope}`);
  if (typeof p.kind === "string") params.kind = t(`audit.handoffKind.${p.kind}`);
  if (e.code === "check.finished") params.status = t(`audit.status.${String(p.status)}`);
  if (e.code.startsWith("delivery.")) params.mount = p.mount ? ` (${String(p.mount)})` : "";
  if (e.code.startsWith("approval.rule")) params.rule = t("audit.rule", { action: t(`audit.ruleAction.${String(p.action)}`), tool: t(`audit.tool.${String(p.tool)}`), scope: p.scope === "worktree" ? t("audit.ruleScopeWorktree") : "" });
  if (e.code === "turn.endTools") params.tools = Object.entries(p.tools as Record<string, number>).map(([k, n]) => `${n} ${t(`audit.tool.${k}`)}`).join(", ");
  return t(`audit.${e.code}`, params);
}
