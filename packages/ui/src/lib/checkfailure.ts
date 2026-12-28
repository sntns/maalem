import type { CheckResult } from "@maalem/protocol";
import { t } from "@/i18n";

/** The end of a check's output is what says why it failed; a whole build log would drown the request. */
export const FAILURE_OUTPUT = 4000;

/** The message that sends a red check back to the agent. The output is what ran wrote: quoted as data, inside a fence. */
export function checkFailurePrompt(r: Pick<CheckResult, "name" | "command" | "mount" | "status" | "exitCode" | "output">): string {
  const status = r.exitCode === undefined ? t(`checks.${r.status}`) : `exit ${r.exitCode}`;
  const head = t("checks.failurePrompt", { name: r.name, command: r.command, mount: r.mount, status });
  const out = (r.output ?? "").trimEnd().slice(-FAILURE_OUTPUT);
  return out ? `${head}\n\n${t("checks.failureOutput")}\n${fenced(out)}` : head;
}

/** Quoted in a fence longer than any it holds, so that nothing in it can close it. */
function fenced(text: string): string {
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${fence}\n${text}\n${fence}`;
}

/** The message that sends a red CI back to the agent. Names, notes and logs come from what ran there: one block of quoted data. */
export function ciFailurePrompt(ci: { what: string; sha: string; jobs: { name: string; step?: string; notes: { message: string; path?: string; line?: number }[]; log?: string }[] }): string {
  const data = ci.jobs.map((j) =>
    [
      `${j.name}${j.step ? ` > ${j.step}` : ""}`,
      ...j.notes.map((n) => `${n.path ? `${n.path}${n.line ? `:${n.line}` : ""}: ` : ""}${n.message}`),
      ...(j.log ? ["", j.log.trimEnd().slice(-FAILURE_OUTPUT)] : []),
    ].join("\n"),
  );
  return `${t("ci.failurePrompt", { what: ci.what, sha: ci.sha })}\n\n${t("ci.failureOutput")}\n${fenced(data.join("\n\n"))}`;
}
