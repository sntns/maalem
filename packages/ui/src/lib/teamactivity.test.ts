import { describe, expect, it } from "vitest";
import type { SessionEvent } from "@maalem/protocol";
import { teamActivity } from "./teamactivity";

const prompt = (seq: number, ts: number, by: string): SessionEvent => ({ seq, ts, kind: "user_prompt", data: { text: `p${seq}`, by } });
const sessions = [{ id: "a", title: "A" }, { id: "b", title: "B" }];
const events = { a: [prompt(1, 10, "ana"), prompt(2, 30, "bob")], b: [prompt(1, 20, "ana")] };

describe("teamActivity", () => {
  it("mixes the sessions, newest first, and says which one", () => {
    expect(teamActivity(sessions, events, (id) => id).map((e) => [e.session, e.ts])).toEqual([["A", 30], ["B", 20], ["A", 10]]);
  });
  it("keeps one person when asked, and no more than the limit", () => {
    expect(teamActivity(sessions, events, (id) => id, "ana").map((e) => e.ts)).toEqual([20, 10]);
    expect(teamActivity(sessions, events, (id) => id, undefined, 1)).toHaveLength(1);
  });
});
