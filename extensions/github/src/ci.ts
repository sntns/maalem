import { ciStateOf, type CiJob, type CiNote, type CiRun, type CiState, type CiStep } from "@maalem/ext-api";
import { run, type ForgeCi } from "@maalem/ext-forge";
import type { Call } from "./adapter.js";

/** One GraphQL query on the repository checked out in `dir` (`$o`, `$n`: its owner and name, which gh fills in). */
export type Query = (dir: string, query: string, vars?: Record<string, number>) => Promise<any>;
export const ghQuery: Query = async (dir, query, vars = {}) =>
  JSON.parse(await run("gh", ["api", "graphql", "-F", "o={owner}", "-F", "n={repo}", ...Object.entries(vars).flatMap(([k, v]) => ["-F", `${k}=${v}`]), "-f", `query=${query}`], { cwd: dir })).data;

/** The log of a job. A recent gh refuses to print the colours of a log unless told to; an older one does not know the option. */
export type ReadLog = (dir: string, job: string) => Promise<string>;
export const ghLog: ReadLog = async (dir, job) => {
  const read = (...o: string[]) => run("gh", ["api", ...o, `repos/{owner}/{repo}/actions/jobs/${job}/logs`], { cwd: dir, timeoutMs: 60_000 });
  return read("--allow-escape-sequences").catch((e) => {
    if (/unknown flag/.test(String(e))) return read();
    throw e;
  });
};

/** The open pull requests listed for a repository, the last touched first. */
const PULLS = 20;
const STEPS = "steps(first:60){nodes{name status conclusion startedAt completedAt}}";
const commit = (detail: string) => `oid messageHeadline committedDate author{name user{login}} statusCheckRollup{contexts(first:80){nodes{__typename
  ...on CheckRun{id databaseId name status conclusion startedAt completedAt detailsUrl checkSuite{app{slug} workflowRun{databaseId workflow{name}}} ${detail}}
  ...on StatusContext{id context state targetUrl createdAt description}}}}`;
const DETAIL = `${STEPS} annotations(first:30){nodes{annotationLevel message path location{start{line}}}}`;
const PULL = "number title url isDraft headRefName baseRefName mergeable author{login}";

const LIST = `query($o:String!,$n:String!){repository(owner:$o,name:$n){nameWithOwner url
  defaultBranchRef{name target{...on Commit{${commit("")}}}}
  pullRequests(states:OPEN,first:${PULLS},orderBy:{field:UPDATED_AT,direction:DESC}){totalCount nodes{${PULL} commits(last:1){nodes{commit{${commit("")}}}}}}}}`;
const MAIN = `query($o:String!,$n:String!){repository(owner:$o,name:$n){url defaultBranchRef{name target{...on Commit{${commit(DETAIL)}}}}}}`;
const ONE = `query($o:String!,$n:String!,$number:Int!){repository(owner:$o,name:$n){pullRequest(number:$number){${PULL} commits(last:1){nodes{commit{${commit(DETAIL)}}}}}}}`;

const ms = (s: string | null | undefined) => (s ? { at: Date.parse(s) } : undefined)?.at;
const span = (x: any) => ({ ...(ms(x.startedAt) ? { startedAt: ms(x.startedAt)! } : {}), ...(ms(x.completedAt) ? { endedAt: ms(x.completedAt)! } : {}) });

function stateOf(status: string, conclusion: string | null): CiState {
  if (status === "IN_PROGRESS") return "running";
  if (status !== "COMPLETED") return "queued";
  if (conclusion === "SUCCESS" || conclusion === "NEUTRAL") return "passed";
  return conclusion === "SKIPPED" || conclusion === "STALE" ? "skipped" : "failed";
}

const MAX_NOTE = 600;
/** GitHub puts its own remarks (an old action, the exit code) on a `.github` file nobody wrote. */
function toNotes(list: any[], logged: boolean): CiNote[] {
  const all = list.filter((a) => a.annotationLevel === "FAILURE").map((a): CiNote => ({ message: String(a.message ?? "").trim().slice(0, MAX_NOTE), ...(a.path && a.path !== ".github" ? { path: String(a.path), ...(a.location?.start?.line ? { line: Number(a.location.start.line) } : {}) } : {}) }));
  const said = all.filter((n) => n.message && !/^Process completed with exit code \d+\.?$/.test(n.message));
  return said.length || logged ? said : all; // the exit code alone: the log says better
}

export function toJob(c: any): CiJob {
  if (c.__typename === "StatusContext") {
    const state: CiState = c.state === "SUCCESS" ? "passed" : c.state === "PENDING" || c.state === "EXPECTED" ? "running" : "failed";
    return { id: String(c.id), name: String(c.context), state, ...(ms(c.createdAt) ? { startedAt: ms(c.createdAt)! } : {}), ...(c.targetUrl ? { url: String(c.targetUrl) } : {}), ...(state === "failed" && c.description ? { notes: [{ message: String(c.description).slice(0, MAX_NOTE) }] } : {}) };
  }
  const state = stateOf(c.status, c.conclusion);
  const steps = c.steps?.nodes?.map((s: any): CiStep => ({ name: String(s.name), state: stateOf(s.status, s.conclusion), ...span(s) }));
  const ours = c.checkSuite?.app?.slug === "github-actions";
  const notes = state === "failed" ? toNotes(c.annotations?.nodes ?? [], ours) : [];
  return {
    id: String(c.databaseId), name: String(c.name), state, ...span(c),
    ...(c.checkSuite?.workflowRun?.workflow?.name ? { workflow: String(c.checkSuite.workflowRun.workflow.name) } : {}),
    ...(c.detailsUrl ? { url: String(c.detailsUrl) } : {}),
    ...(ours && c.status === "COMPLETED" ? { log: true as const } : {}),
    ...(steps?.length ? { steps } : {}), ...(notes.length ? { notes } : {}),
  };
}

const RANK: Record<CiState, number> = { failed: 0, running: 1, queued: 2, passed: 3, skipped: 4 };
function toRun(c: any, of: Pick<CiRun, "branch"> & Partial<CiRun>): CiRun {
  const jobs = ((c?.statusCheckRollup?.contexts?.nodes ?? []) as any[]).filter(Boolean).map(toJob).sort((a, b) => RANK[a.state] - RANK[b.state]);
  const author = c?.author?.user?.login ?? c?.author?.name;
  return { title: String(c?.messageHeadline ?? ""), ...(author ? { author: String(author) } : {}), sha: String(c?.oid ?? ""), at: ms(c?.committedDate) ?? 0, ...of, state: ciStateOf(jobs), jobs };
}
const ofPull = (p: any): CiRun =>
  toRun(p.commits?.nodes?.[0]?.commit, {
    branch: p.headRefName, base: p.baseRefName, number: p.number, title: p.title, url: p.url, ...(p.author?.login ? { author: p.author.login } : {}),
    ...(p.isDraft ? { draft: true } : {}), ...(p.mergeable === "CONFLICTING" ? { conflict: true } : {}),
  });
const ofMain = (r: any): CiRun | undefined => (r.defaultBranchRef ? toRun(r.defaultBranchRef.target, { branch: r.defaultBranchRef.name, url: `${r.url}/commits/${r.defaultBranchRef.name}` }) : undefined);

const TIME = /^\uFEFF?(\d{4}-\d\d-\d\dT[\d:.]+Z) ?/;
/** What a step wrote, from the log of its whole job: a log has no step names, but a time on each line. Without a step, all of it. */
export function stepLog(log: string, step?: CiStep): string {
  // eslint-disable-next-line no-control-regex
  const plain = (l: string) => l.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/^##\[(?:group|error|warning|command)\]/, "");
  const out: string[] = [];
  let within = !step?.startedAt;
  let failedAt = 0;
  for (const line of log.split(/\r?\n/)) {
    const at = TIME.exec(line)?.[1];
    // the forge gives a step's times to the second; a line without a time goes on with the one before
    if (at && step?.startedAt) within = Date.parse(at) >= step.startedAt && Date.parse(at) < (step.endedAt ?? Infinity) + 1000;
    const text = line.replace(TIME, "");
    if (within && text !== "##[endgroup]") out.push(plain(text));
    if (within && text.startsWith("##[error]")) failedAt = out.length;
  }
  // the second it ended in is also the next step's first: a failed step says its last word in an error
  return (step?.state === "failed" && failedAt ? out.slice(0, failedAt) : out).join("\n").trim();
}

export function githubCi(call: Call, query: Query = ghQuery, readLog: ReadLog = ghLog): ForgeCi {
  const run = async (dir: string, number?: number): Promise<CiRun> => {
    const r = (await query(dir, number ? ONE : MAIN, number ? { number } : {})).repository;
    const found = number ? r?.pullRequest && ofPull(r.pullRequest) : r && ofMain(r);
    if (!found) throw new Error(number ? `there is no pull request #${number}` : "the repository has no commit yet");
    return found;
  };
  return {
    async repo(dir) {
      const r = (await query(dir, LIST)).repository;
      // how far the jobs at work are: their steps, asked for them alone (with those of every job the first request would cost ten times more)
      const checks = [r.defaultBranchRef?.target, ...(r.pullRequests?.nodes ?? []).map((p: any) => p.commits?.nodes?.[0]?.commit)].flatMap((c: any) => c?.statusCheckRollup?.contexts?.nodes ?? []);
      const working = checks.filter((c: any) => c?.status === "IN_PROGRESS").slice(0, 20);
      if (working.length) {
        const nodes = (await query(dir, `query{${working.map((c: any, i: number) => `j${i}:node(id:${JSON.stringify(c.id)}){...on CheckRun{${STEPS}}}`).join(" ")}}`).catch(() => ({}))) ?? {};
        working.forEach((c: any, i: number) => (c.steps = nodes[`j${i}`]?.steps));
      }
      const pulls = ((r.pullRequests?.nodes ?? []) as any[]).map(ofPull);
      const main = ofMain(r);
      const more = (r.pullRequests?.totalCount ?? 0) - pulls.length;
      return { name: String(r.nameWithOwner), runs: [...pulls, ...(main ? [main] : [])], ...(more > 0 ? { more } : {}) };
    },
    run,
    async log(dir, job, step) {
      if (!/^\d+$/.test(job)) throw new Error("this check has no log here");
      const text = await readLog(dir, job).catch((e) => {
        throw /HTTP 40[4]|not found/i.test(String(e)) ? new Error("the log is not there yet, or no longer") : e;
      });
      return stepLog(text, step);
    },
    async rerun(dir, number) {
      // only what failed, and only on the commit shown: a later one has runs of its own
      const { sha } = await run(dir, number);
      const runs = JSON.parse(await call(dir, "GET", `repos/{owner}/{repo}/actions/runs?head_sha=${sha}&per_page=100`)).workflow_runs as { id: number; status: string; conclusion: string | null }[];
      const failed = runs.filter((r) => r.status === "completed" && ["failure", "timed_out", "cancelled", "startup_failure"].includes(r.conclusion ?? ""));
      if (!failed.length) throw new Error("nothing to run again: no finished workflow failed on this commit");
      for (const r of failed) await call(dir, "POST", `repos/{owner}/{repo}/actions/runs/${r.id}/rerun-failed-jobs`);
    },
  };
}
