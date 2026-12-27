import { describe, expect, it } from "vitest";
import type { SessionEvent } from "@maalem/protocol";
import { raceStats } from "./racestats";

const ev = (seq: number, ts: number, kind: string, data: unknown = {}): SessionEvent => ({ seq, ts, kind, data });

describe("raceStats", () => {
  it("adds up the turns, with what the agent reported", () => {
    const s = raceStats(
      [ev(1, 1000, "user_prompt"), ev(2, 1500, "update", { sessionUpdate: "usage_update", cost: { amount: 0.5, currency: "USD" } }), ev(3, 4000, "turn_end", { usage: { inputTokens: 10, outputTokens: 5 } }), ev(4, 10_000, "user_prompt"), ev(5, 11_000, "turn_end")],
      99_000,
    );
    expect(s).toEqual({ ms: 4000, tokens: 15, cost: 0.5, currency: "USD" });
  });
  it("counts the turn under way up to now, and stops one whose agent went away", () => {
    expect(raceStats([ev(1, 1000, "user_prompt")], 6000).ms).toBe(5000);
    expect(raceStats([ev(1, 1000, "user_prompt"), ev(2, 2000, "agent_exit")], 60_000).ms).toBe(1000);
  });
});
