import type { SessionPullRequest } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import { currentPull, pullSaid, pullStates } from "./pullrequests";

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
    for (const o of [{}, { state: "closed" as const }, { conflict: true as const }]) expect(pullStates()).toContain(pullSaid(pr(o)).text);
  });
});
