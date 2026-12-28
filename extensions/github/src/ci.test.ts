import { describe, expect, it } from "bun:test";
import type { Call } from "./adapter.js";
import { githubCi, stepLog, toJob } from "./ci.js";

const check = (over: object = {}) => ({
  __typename: "CheckRun", id: "n1", databaseId: 11, name: "check", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-01-02T10:00:00Z", completedAt: "2026-01-02T10:00:46Z",
  detailsUrl: "https://github.com/o/r/actions/runs/5/job/11", checkSuite: { app: { slug: "github-actions" }, workflowRun: { databaseId: 5, workflow: { name: "CI" } } }, ...over,
});
const commit = (nodes: object[], over: object = {}) => ({ oid: "abc", messageHeadline: "Fix the thing", committedDate: "2026-01-02T09:59:00Z", author: { name: "Ada", user: { login: "ada" } }, statusCheckRollup: { contexts: { nodes } }, ...over });
const pull = (number: number, nodes: object[], over: object = {}) => ({ number, title: `PR ${number}`, url: `https://github.com/o/r/pull/${number}`, isDraft: false, headRefName: "fix", baseRefName: "main", mergeable: "MERGEABLE", author: { login: "bob" }, commits: { nodes: [{ commit: commit(nodes) }] }, ...over });
const repo = { nameWithOwner: "o/r", url: "https://github.com/o/r", defaultBranchRef: { name: "main", target: commit([check()]) }, pullRequests: { totalCount: 23, nodes: [pull(7, [check({ status: "IN_PROGRESS", conclusion: null, completedAt: null }), check({ databaseId: 12, conclusion: "FAILURE" })], { mergeable: "CONFLICTING" }), pull(8, [])] } };
const none: Call = async () => { throw new Error("no REST call expected"); };

describe("github CI", () => {
  it("lists the open pull requests then the default branch, the failed jobs first, and says how many are left out", async () => {
    const got = await githubCi(none, async () => ({ repository: repo })).repo("/r");
    expect(got).toMatchObject({ name: "o/r", more: 21 });
    expect(got.runs.map((r) => [r.number, r.branch, r.state, r.jobs.map((j) => j.state)])).toEqual([[7, "fix", "failed", ["failed", "running"]], [8, "fix", "none", []], [undefined, "main", "passed", ["passed"]]]);
    expect(got.runs[0]).toMatchObject({ conflict: true, author: "bob", sha: "abc", base: "main" });
    expect(got.runs[2]).toMatchObject({ title: "Fix the thing", author: "ada", url: "https://github.com/o/r/commits/main" });
  });

  it("asks how far the jobs at work are, and lists them all the same when that fails", async () => {
    const steps = { nodes: [{ name: "a", status: "COMPLETED", conclusion: "SUCCESS" }, { name: "b", status: "IN_PROGRESS", conclusion: null }] };
    const asked: string[] = [];
    const list = (more: () => Promise<any>) => githubCi(none, async (_d, q) => (q.includes("pullRequests(") ? { repository: structuredClone(repo) } : (asked.push(q), more()))).repo("/r");
    const job = async (more: () => Promise<any>) => (await list(more)).runs[0]!.jobs[1]!;
    expect((await job(async () => ({ j0: { steps } }))).steps!.map((s) => s.state)).toEqual(["passed", "running"]);
    expect(asked[0]).toContain('node(id:"n1")');
    expect((await job(async () => { throw new Error("down"); })).steps).toBeUndefined();
  });

  it("reads a job's steps and what it says of its failure, without the forge's own remarks", () => {
    const at = (path: string, line: number, message: string, annotationLevel = "FAILURE") => ({ annotationLevel, message, path, location: { start: { line } } });
    const job = toJob(check({ conclusion: "FAILURE",
      steps: { nodes: [{ name: "Run bun test", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-01-02T10:00:10Z", completedAt: "2026-01-02T10:00:34Z" }, { name: "Run bunx vitest run", status: "COMPLETED", conclusion: "SKIPPED", startedAt: null, completedAt: null }] },
      annotations: { nodes: [at(".github", 2, "Node.js 20 is deprecated", "WARNING"), at(".github", 9, "Process completed with exit code 1."), at("src/a.test.ts", 354, "Expected 1\nReceived 2")] } }));
    expect(job).toMatchObject({ id: "11", workflow: "CI", state: "failed", log: true, notes: [{ path: "src/a.test.ts", line: 354, message: "Expected 1\nReceived 2" }] });
    expect(job.steps!.map((s) => [s.name, s.state, (s.endedAt ?? 0) - (s.startedAt ?? 0)])).toEqual([["Run bun test", "failed", 24_000], ["Run bunx vitest run", "skipped", 0]]);
    // the exit code alone says less than the log; where there is none, it is better than nothing
    const exit = { conclusion: "FAILURE", annotations: { nodes: [at(".github", 9, "Process completed with exit code 1.")] } };
    expect(toJob(check(exit)).notes).toBeUndefined();
    expect(toJob(check({ ...exit, checkSuite: { app: { slug: "other" } } })).notes).toEqual([{ message: "Process completed with exit code 1." }]);
  });

  it("takes in what other services report: they have no log here", () => {
    const status = (state: string) => toJob({ __typename: "StatusContext", id: "s", context: "deploy/eu1", state, targetUrl: "https://ci.test/1", createdAt: "2026-01-02T10:00:00Z", description: "timed out" });
    expect(status("FAILURE")).toEqual({ id: "s", name: "deploy/eu1", state: "failed", startedAt: Date.parse("2026-01-02T10:00:00Z"), url: "https://ci.test/1", notes: [{ message: "timed out" }] });
    expect(status("PENDING").state).toBe("running");
    expect(toJob(check({ checkSuite: { app: { slug: "netlify" }, workflowRun: null } })).log).toBeUndefined();
  });

  it("cuts the log of a step out of its job's, without times, colours or the runner's marks", async () => {
    const log = "\uFEFF2026-01-02T10:00:05.1Z before\r\n2026-01-02T10:00:10.2Z ##[group]Run bun test\r\n2026-01-02T10:00:10.3Z ##[endgroup]\r\n2026-01-02T10:00:33.9Z \u001b[31m(fail)\u001b[0m it works\r\nat a.ts:3\r\n2026-01-02T10:00:34.8Z ##[error]Process completed with exit code 1.\r\n2026-01-02T10:00:34.9Z Post job cleanup.\r\n2026-01-02T10:00:36.0Z after\r\n";
    const step = { name: "Run bun test", state: "failed" as const, startedAt: Date.parse("2026-01-02T10:00:10Z"), endedAt: Date.parse("2026-01-02T10:00:34Z") };
    expect(stepLog(log, step)).toBe("Run bun test\n(fail) it works\nat a.ts:3\nProcess completed with exit code 1.");
    expect(stepLog(log)).toStartWith("before\n");
    const ci = githubCi(none, async () => ({}), async () => { throw new Error("gh: Not Found (HTTP 404)"); });
    await expect(ci.log("/r", "11")).rejects.toThrow("the log is not there yet");
    await expect(ci.log("/r", "../x")).rejects.toThrow("no log here");
  });

  it("runs again only the finished workflows that failed on the commit shown", async () => {
    const calls: string[] = [];
    const runs = [{ id: 1, status: "completed", conclusion: "failure" }, { id: 2, status: "completed", conclusion: "success" }, { id: 3, status: "in_progress", conclusion: null }];
    const call: Call = async (_d, method, path) => (calls.push(`${method} ${path}`), JSON.stringify({ workflow_runs: runs }));
    const ci = githubCi(call, async () => ({ repository: { pullRequest: pull(7, [check()]) } }));
    await ci.rerun("/r", 7);
    expect(calls).toEqual(["GET repos/{owner}/{repo}/actions/runs?head_sha=abc&per_page=100", "POST repos/{owner}/{repo}/actions/runs/1/rerun-failed-jobs"]);
    runs.splice(0, 1);
    await expect(ci.rerun("/r", 7)).rejects.toThrow("nothing to run again");
  });

  it("says when there is no such pull request", async () => {
    await expect(githubCi(none, async () => ({ repository: { pullRequest: null } })).run("/r", 99)).rejects.toThrow("no pull request #99");
  });
});
