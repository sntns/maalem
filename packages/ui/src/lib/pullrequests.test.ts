import type { SessionPullRequest } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import { currentPull, pullSaid, pullTab } from "./pullrequests";

const pr = (o: Partial<SessionPullRequest> = {}): SessionPullRequest => ({ number: 1, url: "https://x.test/1", state: "open", ci: "none", ...o });

describe("a session's pull request", () => {
  it("is the last one still open, else the last one", () => {
    const [a, b, c] = [pr({ number: 1, state: "merged" }), pr({ number: 2 }), pr({ number: 3, state: "closed" })];
    expect(currentPull({ pullRequests: [a, b, c] })?.number).toBe(2);
    expect(currentPull({ pullRequests: [a, c] })?.number).toBe(3);
    expect(currentPull({})).toBeUndefined();
  });
  it("says what stops it first", () => {
    const said = (o: Partial<SessionPullRequest>) => { const s = pullSaid(pr(o)); return `${s.text} ${s.tone}`; };
    expect(said({ ci: "failed", conflict: true })).toBe("CI en échec bad");
    expect(said({ ci: "passed", conflict: true })).toBe("en conflit bad");
    expect(said({ ci: "running", draft: true })).toBe("CI en cours quiet");
    expect(said({ ci: "passed" })).toBe("CI réussie good");
    expect(said({ draft: true })).toBe("brouillon quiet");
    expect(said({ state: "merged", ci: "failed" })).toBe("fusionnée good");
  });
  it("is the one in trouble when several are open, then one at work", () => {
    const many = [pr({ number: 1, ci: "failed" }), pr({ number: 2, ci: "running" }), pr({ number: 3, ci: "passed" })];
    expect(currentPull({ pullRequests: many })?.number).toBe(1);
    expect(currentPull({ pullRequests: many.slice(1) })?.number).toBe(2);
  });
  it("puts a sign on the tab while one is open, how many when there are several, and nothing once it is over", () => {
    expect(pullTab({ pullRequests: [pr({ ci: "passed" })] })).toEqual({ text: "", tone: "quiet", mark: "passed", title: "#1 CI réussie" });
    expect(pullTab({ pullRequests: [pr({ number: 1, state: "merged" }), pr({ number: 2, conflict: true, ci: "passed" }), pr({ number: 3 })] })).toEqual({ text: "2", tone: "quiet", mark: "failed", title: "#2 en conflit" });
    for (const list of [[], [pr()], [pr({ state: "merged", ci: "passed" })], [pr({ state: "closed" })]]) expect(pullTab({ pullRequests: list })).toBeUndefined();
  });
});
