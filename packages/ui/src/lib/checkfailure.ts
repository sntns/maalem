import { FAILURE_OUTPUT, ciFailureData, fenced, type CheckResult } from "@maalem/protocol";
import { t } from "@/i18n";

/** The message that sends a red check back to the agent. The output is what ran wrote: quoted as data, inside a fence. */
export function checkFailurePrompt(r: Pick<CheckResult, "name" | "command" | "mount" | "status" | "exitCode" | "output">): string {
  const status = r.exitCode === undefined ? t(`checks.${r.status}`) : `exit ${r.exitCode}`;
  const head = t("checks.failurePrompt", { name: r.name, command: r.command, mount: r.mount, status });
  const out = (r.output ?? "").trimEnd().slice(-FAILURE_OUTPUT);
  return out ? `${head}\n\n${t("checks.failureOutput")}\n${fenced(out)}` : head;
}

/** The message that sends a red CI back to the agent. */
export function ciFailurePrompt(ci: { what: string; sha: string; jobs: Parameters<typeof ciFailureData>[0] }): string {
  return `${t("ci.failurePrompt", { what: ci.what, sha: ci.sha })}\n\n${t("ci.failureOutput")}\n${ciFailureData(ci.jobs)}`;
}
