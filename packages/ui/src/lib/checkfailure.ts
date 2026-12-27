import type { CheckResult } from "@maalem/protocol";
import { t } from "@/i18n";

/** The end of a check's output is what says why it failed; a whole build log would drown the request. */
export const FAILURE_OUTPUT = 4000;

/** The message that sends a red check back to the agent. The output is what ran wrote: quoted as data, inside a fence. */
export function checkFailurePrompt(r: Pick<CheckResult, "name" | "command" | "mount" | "status" | "exitCode" | "output">): string {
  const status = r.exitCode === undefined ? t(`checks.${r.status}`) : `exit ${r.exitCode}`;
  const head = t("checks.failurePrompt", { name: r.name, command: r.command, mount: r.mount, status });
  const out = (r.output ?? "").trimEnd().slice(-FAILURE_OUTPUT);
  if (!out) return head;
  // a fence longer than any the output holds, so that nothing in it can close it
  const fence = "`".repeat(Math.max(3, ...[...out.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${head}\n\n${t("checks.failureOutput")}\n${fence}\n${out}\n${fence}`;
}
