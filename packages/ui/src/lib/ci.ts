import type { CiJob, CiNote, CiRepo, CiRun, CiState, CiStep } from "@maalem/protocol";
import { t } from "@/i18n";
import { ciFailurePrompt } from "@/lib/checkfailure";
import type { TabTone } from "@/lib/sessionviews";
import { elapsed } from "@/lib/working";

/** What a page asks about: a pull request of a session, or one (or the default branch) of a repository. */
export type CiTarget = { session: string; url: string } | { repo: string; number?: number };

export const CI_TONE: Record<CiState | "none", TabTone> = { failed: "bad", running: "read", queued: "quiet", passed: "good", skipped: "quiet", none: "quiet" };
export const CI_BAR: Record<CiState, string> = { failed: "bg-red-500", running: "bg-sky-500", queued: "bg-muted-foreground/25", passed: "bg-emerald-500", skipped: "bg-muted-foreground/25" };

/** "Run actions/checkout@3d3c42e…" is how the forge names a step nobody named: the pinned commit tells a reader nothing. */
export const stepName = (name: string) => name.replace(/^(Post )?Run /, "$1").replace(/@[0-9a-f]{40}\b/g, "");
/** The steps worth a line: the runner's own (setting up, cleaning after each action) only when they went wrong or are at work. */
export const stepsShown = (steps: readonly CiStep[]) => steps.filter((s) => s.state === "failed" || s.state === "running" || !/^(Set up job|Complete job|Post )/.test(s.name));

export const spanOfJob = (j: Pick<CiJob, "startedAt" | "endedAt">, now: number) => (j.startedAt ? elapsed((j.endedAt ?? now) - j.startedAt) : "");
/** From the first job that started to the last that ended; nothing while one is still to end. */
export function spanOfRun(run: CiRun): number | undefined {
  const ran = run.jobs.filter((j) => j.state !== "skipped");
  if (!ran.length || ran.some((j) => !j.startedAt || !j.endedAt)) return undefined;
  return Math.max(...ran.map((j) => j.endedAt!)) - Math.min(...ran.map((j) => j.startedAt!));
}
/** How far a job at work is: the step it is at, among all of them. */
export function progressOf(j: CiJob): { at: number; of: number } | undefined {
  const i = j.steps?.findIndex((s) => s.state === "running") ?? -1;
  return i < 0 ? undefined : { at: i + 1, of: j.steps!.length };
}
export const failedJobs = (run: CiRun) => run.jobs.filter((j) => j.state === "failed");

/** Where a run is, in one line: what failed first, else what is at work, else how long it took. */
export function ciSaid(run: CiRun): string {
  const failed = failedJobs(run);
  if (failed.length) return failed.length > 1 ? t("ci.failedJobs", { name: failed[0]!.name, count: failed.length - 1 }) : t("ci.failedJob", { name: failed[0]!.name });
  const working = run.jobs.find((j) => j.state === "running");
  if (working) {
    const p = progressOf(working);
    return p ? t("ci.step", { name: working.name, ...p }) : t("ci.working", { name: working.name });
  }
  if (run.state === "queued" || run.state === "running") return t("ci.queued");
  if (run.state === "none") return t("ci.none");
  const span = spanOfRun(run);
  return span === undefined ? t("ci.passed") : t("ci.passedIn", { span: elapsed(span) });
}
/** "2 failed, 1 running, 3 passed", each in its colour. */
export const ciCounts = (run: CiRun) =>
  (["failed", "running", "queued", "passed"] as const).flatMap((state) => {
    const n = run.jobs.filter((j) => j.state === state).length;
    return n ? [{ state, text: t(`ci.count.${state}`, { count: n }) }] : [];
  });

export const redRuns = (list: readonly CiRepo[]) => list.reduce((n, r) => n + r.runs.filter((x) => x.state === "failed").length, 0);
const moving = (list: readonly CiRepo[]) => list.some((r) => r.runs.some((x) => x.state === "running" || x.state === "queued"));
/** How long to wait before asking the forge again, for the list: often while it is looked at and something moves, seldom for the count of its tab. */
export const listEvery = (list: readonly CiRepo[], shown: boolean) => (!shown ? 180_000 : moving(list) ? 15_000 : 60_000);
/** The same for one run on screen. One that is over can still be started again elsewhere. */
export const runEvery = (run: CiRun | undefined) => (run && run.state !== "running" && run.state !== "queued" ? 45_000 : 8_000);

/** What the agent is told of a red CI: each failed job, where, and the end of what the first one wrote. */
export function ciPrompt(run: CiRun, logs: Record<string, string>): string {
  return ciFailurePrompt({ what: run.number ? `#${run.number}` : run.branch, sha: run.sha.slice(0, 7), jobs: failedJobs(run).map((j) => ({ name: j.name, step: j.steps?.find((s) => s.state === "failed")?.name, notes: j.notes ?? [], log: logs[j.id] })) });
}
export const noteWhere = (n: CiNote) => (n.path ? `${n.path}${n.line ? `:${n.line}` : ""}` : "");
