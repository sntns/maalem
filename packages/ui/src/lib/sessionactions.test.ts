import { describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "@maalem/protocol";
import { linksOpen } from "./history";
import { sessionActions } from "./sessionactions";

const session = (o: Partial<SessionSummary> = {}) => ({ id: "s1", agent: "claude-code", mounts: [], ...o }) as unknown as SessionSummary;
const store = () => ({ agents: [], linksOf: () => [] as never[], showRace: vi.fn(), resume: vi.fn(), view: { kind: "session" } as unknown });

describe("sessionActions", () => {
  it("offers only what applies to the session", () => {
    expect(sessionActions(store(), session()).map((a) => a.key)).toEqual(["links", "history"]);
    expect(sessionActions(store(), session({ raceId: "r", resumable: true, continueCommand: "claude -r x" })).map((a) => a.key)).toEqual(["race", "links", "history", "continue", "resume"]);
  });
  it("runs them against the store", () => {
    const s = store();
    const by = Object.fromEntries(sessionActions(s, session({ raceId: "r", resumable: true })).map((a) => [a.key, a]));
    by.race!.run();
    by.resume!.run();
    by.history!.run();
    by.links!.run();
    expect(s.showRace).toHaveBeenCalledWith("r");
    expect(s.resume).toHaveBeenCalled();
    expect(s.view).toEqual({ kind: "audit", scope: { session: "s1" } });
    expect(linksOpen.value).toBe(true);
    linksOpen.value = false;
  });
});
