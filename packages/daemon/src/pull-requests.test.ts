import { expect, test } from "bun:test";
import type { SessionEvent } from "@maalem/protocol";
import type { PullRequestGlance } from "@maalem/ext-api";
import { ciOf, PR_POLL_MS, PR_RETRY_MS, PullRequests, type PullRequestDeps } from "./pull-requests.js";

const URL1 = "https://github.com/o/app/pull/7";
const glance = (o: Partial<PullRequestGlance> = {}): PullRequestGlance => ({ number: 7, url: URL1, state: "open", draft: false, head: "b", mergeable: true, checks: [{ name: "ci", status: "pending" }], ...o });

function fake(o: { recorded?: string[]; dirs?: string[]; answer?: (dir: string) => PullRequestGlance } = {}) {
  const events: SessionEvent[] = [];
  const it = { now: 1_000_000, watched: true, asked: 0, changed: 0, logs: [] as string[], answer: o.answer ?? (() => glance()) };
  const session = { id: "s", events, recorded: o.recorded ?? [], dirs: o.dirs ?? ["/app"] };
  const deps: PullRequestDeps = {
    sessions: () => [session],
    forge: (url) => {
      const n = /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/(\d+)$/.exec(url)?.[1];
      return n ? { number: Number(n), glance: async (dir) => (it.asked++, it.answer(dir)) } : undefined;
    },
    record: (_s, url) => void events.push({ seq: events.length + 1, ts: it.now, kind: "pull_request", data: { url } }),
    watched: () => it.watched,
    changed: () => void it.changed++,
    log: (m) => void it.logs.push(m),
    now: () => it.now,
  };
  return { it, deps, session, prs: new PullRequests(deps), events };
}
const call = (o: object): SessionEvent => ({ seq: 1, ts: 1, kind: "update", data: { sessionUpdate: "tool_call_update", toolCallId: "t1", ...o } });

test("one failure is a failure, what still runs comes next, and no check is not a pass", () => {
  const of = (...status: PullRequestGlance["checks"][number]["status"][]) => ciOf(status.map((s) => ({ name: s, status: s })));
  expect([of("success", "pending", "failure"), of("success", "pending"), of("success", "skipped", "neutral"), of("skipped"), of()]).toEqual(["failed", "running", "passed", "none", "none"]);
});

test("follows a delivered pull request while it is open, and tells only what changed", async () => {
  const { it, session, prs } = fake({ recorded: [URL1] });
  await prs.tick();
  expect(prs.of(session)).toEqual([{ number: 7, url: URL1, state: "open", ci: "running" }]);
  await prs.tick();
  expect([it.asked, it.changed]).toEqual([1, 1]);
  it.now += PR_POLL_MS;
  await prs.tick();
  expect([it.asked, it.changed]).toEqual([2, 1]);
  it.answer = () => glance({ checks: [{ name: "ci", status: "success" }], mergeable: false, draft: true });
  prs.due("s"); // it may just have pushed
  await prs.tick();
  expect(prs.of(session)).toEqual([{ number: 7, url: URL1, state: "open", ci: "passed", draft: true, conflict: true }]);
  it.answer = () => glance({ state: "merged", mergeable: false });
  it.now += PR_POLL_MS;
  await prs.tick();
  expect(prs.of(session)).toEqual([{ number: 7, url: URL1, state: "merged", ci: "running" }]);
  it.now += 10 * PR_POLL_MS;
  await prs.tick();
  expect(it.asked).toBe(4); // merged for good
});

test("a closed pull request may be reopened: it is still looked at, less often", async () => {
  const { it, session, prs } = fake({ recorded: [URL1], answer: () => glance({ state: "closed" }) });
  await prs.tick();
  it.now += PR_POLL_MS;
  await prs.tick();
  expect(it.asked).toBe(1);
  it.answer = () => glance();
  it.now += PR_RETRY_MS;
  await prs.tick();
  expect(prs.of(session)).toMatchObject([{ state: "open" }]);
});

test("asks nothing while nobody looks", async () => {
  const { it, prs } = fake({ recorded: [URL1] });
  it.watched = false;
  await prs.tick();
  expect(it.asked).toBe(0);
});

test("a forge out of reach leaves what was known, says so once, and is asked less often", async () => {
  const { it, session, prs } = fake({ recorded: [URL1] });
  await prs.tick();
  it.answer = () => { throw new Error("offline"); };
  for (let i = 0; i < 3; i++) { it.now += PR_POLL_MS; await prs.tick(); }
  expect(prs.of(session)).toHaveLength(1);
  expect([it.asked, it.logs.length]).toEqual([2, 1]);
  it.now += PR_RETRY_MS;
  await prs.tick();
  expect([it.asked, it.logs.length]).toEqual([3, 1]);
});

test("the same number in another repository is not this pull request", async () => {
  const { session, prs } = fake({ recorded: [URL1], dirs: ["/other", "/app"], answer: (dir) => glance(dir === "/other" ? { url: "https://github.com/o/other/pull/7", state: "merged" } : {}) });
  await prs.tick();
  expect(prs.of(session)).toMatchObject([{ url: URL1, state: "open" }]);
});

test("finds the pull request an agent opens in its shell", async () => {
  const { events, session, prs } = fake();
  prs.see("s", call({ rawInput: { command: "git push && gh pr create --draft --title x" } }));
  prs.see("s", call({ status: "completed", rawOutput: `remote: https://github.com/o/app/compare\n${URL1}\n` }));
  expect(events.map((e) => e.data)).toEqual([{ url: URL1 }]);
  await prs.tick();
  expect(prs.of(session)).toHaveLength(1);
  // said again by a later command: already known
  prs.see("s", call({ toolCallId: "t2", rawInput: { command: "gh pr create" }, status: "completed", rawOutput: URL1 }));
  expect(events).toHaveLength(1);
});

test("a pull request only read about is not the session's", () => {
  const { events, prs } = fake();
  prs.see("s", call({ rawInput: { command: "gh pr view 7" }, status: "completed", rawOutput: URL1 }));
  prs.see("s", call({ toolCallId: "t2", rawInput: { command: "gh pr create" }, status: "failed", rawOutput: URL1 }));
  for (const [i, command] of ['grep -rn "gh pr create" CLAUDE.md', "gh pr create --help && gh pr list", "echo gh pr create"].entries()) prs.see("s", call({ toolCallId: `q${i}`, rawInput: { command }, status: "completed", rawOutput: URL1 }));
  prs.see("s", call({ toolCallId: "t3", rawInput: { command: "gh pr create" }, status: "completed", rawOutput: "https://example.test/pull/7" }));
  expect(events).toEqual([]);
});

test("tells what it takes to act on a pull request, when the forge gave its commit", async () => {
  const { it, deps, prs } = fake({ recorded: [URL1] });
  const seen: unknown[] = [];
  deps.looked = (id, pr, look) => void seen.push([id, pr.ci, look]);
  await prs.tick();
  it.now += PR_POLL_MS;
  it.answer = () => glance({ headSha: "abc", mergeState: "blocked", checks: [{ name: "a", status: "failure" }, { name: "b", status: "pending" }] });
  await prs.tick();
  expect(seen).toEqual([["s", "running", undefined], ["s", "failed", { dir: "/app", head: "b", sha: "abc", pending: true, failed: ["a"], landable: false, blocked: true }]]);
});
