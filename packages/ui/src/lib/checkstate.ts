import type { CheckDef, CheckResult } from "@maalem/protocol";

/** What a session's checks come to, in one word: `stale` = they ran before the last turn, `none` = never run. */
export type ChecksState = { is: "failed"; count: number } | { is: "running" | "passed" | "stale" | "none" };

/** Undefined when the workspace has no check. A result older than the last turn says nothing of the code as it is now, a red one included. */
export function checksState(defs: Pick<CheckDef, "id">[], results: CheckResult[]): ChecksState | undefined {
  if (!defs.length) return undefined;
  const mine = results.filter((r) => defs.some((d) => d.id === r.checkId)); // a check since deleted no longer counts
  const failed = mine.filter((r) => r.status !== "running" && r.status !== "passed" && !r.stale).length;
  if (failed) return { is: "failed", count: failed };
  if (mine.some((r) => r.status === "running")) return { is: "running" };
  if (!mine.length) return { is: "none" };
  if (mine.some((r) => r.stale)) return { is: "stale" };
  return { is: defs.every((d) => mine.some((r) => r.checkId === d.id)) ? "passed" : "none" };
}
