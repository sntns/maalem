import type { SessionEvent } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import type { AttentionItem } from "./attention";
import { doing, lastAsked, latestSpan, sessionLine, sinceWhen, turnSpan } from "./sessionnow";

const NOW = new Date(2026, 11, 28, 15, 0).getTime();
const MIN = 60_000, H = 60 * MIN;
const ev = (seq: number, kind: string, data: unknown = {}, ts = seq): SessionEvent => ({ seq, ts, kind, data });
const s = (state: string, o = {}) => ({ state, createdAt: NOW - 26 * H, pendingApprovals: 0, ...o }) as Parameters<typeof sessionLine>[0];
const item = (kind: string) => ({ kind }) as AttentionItem;
const line = (state: string, o: Partial<Parameters<typeof sessionLine>[1]> = {}) => sessionLine(s(state), { span: {}, unread: 0, now: NOW, ...o });

describe("since when", () => {
  it("says minutes, hours, yesterday, days, then the date; nothing for a moment ago", () => {
    expect([30_000, 6 * MIN, 3 * H, 20 * H, 3 * 24 * H, undefined].map((d) => sinceWhen(d === undefined ? undefined : NOW - d, NOW))).toEqual(["", "6 min", "3 h", "hier", "3 j", ""]);
    expect(sinceWhen(new Date(2026, 10, 3).getTime(), NOW)).toMatch(/^3 nov/);
  });
});

describe("what a session is at", () => {
  it("says what it waits on before anything else", () => {
    expect(line("working", { item: item("approval") })).toBe("Attend votre accord");
    expect(line("idle", { item: item("handoff"), unread: 2 })).toBe("Proposition à valider");
    expect(line("failed", { unread: 2 })).toBe("En erreur");
  });
  it("says how long it has worked, that there is something to review, or since when it rests", () => {
    expect(line("working", { span: { start: NOW - 6 * MIN, end: NOW - 9 * H }, unread: 4 })).toBe("Au travail, 6 min");
    expect(line("idle", { unread: 1, span: { end: NOW - 5 * MIN } })).toBe("A fini, à relire");
    expect(line("idle", { item: item("done"), span: { end: NOW - 5 * MIN } })).toBe("A fini, 5 min");
    expect(line("suspended", { span: { end: NOW - 20 * H } })).toBe("A fini, hier");
    expect(line("idle")).toBe("Prête"); // never ran, or its log is not there yet: no time is better than a wrong one
  });
  it("says so when the daemon stopped under its last turn", () => {
    const o = { turnStartedAt: NOW - 5 * MIN, turnEndedAt: NOW - 3 * H };
    expect(sessionLine(s("suspended", o), { span: latestSpan(o, {}), unread: 4, now: NOW })).toBe("Interrompue, 5 min");
  });
  it("is not done while its agent works by itself or waits for what it started", () => {
    const span = { start: NOW - 6 * MIN, end: NOW - 9 * MIN };
    const review = { id: "a", kind: "agent", label: "Review the merge", returns: true };
    const on = (o: object) => sessionLine(s("idle", o), { span, unread: 1, now: NOW });
    expect(on({ ownTurn: true, background: [review] })).toBe("Au travail, 6 min");
    expect(on({ background: [review] })).toBe("Attend : Review the merge");
    expect(on({ background: [review, { ...review, id: "b", label: "CI" }] })).toBe("Attend : Review the merge (+ 1)");
    expect(on({ background: [{ ...review, label: "" }] })).toBe("Attend : un agent");
    expect(on({ background: [{ id: "c", kind: "command", label: "bun run dev", returns: false }] })).toBe("A fini, à relire"); // a server never ends
  });
  it("is not fooled by a log that is still loading", () => {
    const list = { turnStartedAt: NOW - 3 * MIN, turnEndedAt: NOW - 2 * MIN };
    const span = latestSpan(list, { start: NOW - 15 * H, end: NOW - 15 * H });
    expect(sessionLine(s("idle", list), { span, unread: 0, now: NOW })).toBe("A fini, 2 min");
    expect(latestSpan({}, { start: 1, end: 2 })).toEqual({ start: 1, end: 2 }); // an older daemon says nothing
    expect(latestSpan(list, { start: NOW })).toEqual({ start: NOW, end: NOW - 2 * MIN }); // the event came before the list
  });
});

describe("read from the log", () => {
  const tool = (seq: number, id: string, status: string, o = {}) => ev(seq, "update", { sessionUpdate: seq % 2 ? "tool_call" : "tool_call_update", toolCallId: id, title: "bun test", kind: "execute", status, ...o });
  it("the last turn's start and end", () => {
    expect(turnSpan([ev(1, "user_prompt"), ev(2, "turn_end"), ev(3, "user_prompt")])).toEqual({ start: 3, end: 2 });
    expect(turnSpan([ev(1, "user_prompt"), ev(2, "turn_end"), ev(3, "own_turn", { phase: "start" }), ev(4, "own_turn", { phase: "end" })])).toEqual({ start: 3, end: 4 });
    expect(turnSpan([])).toEqual({});
  });
  it("the call that runs, by its own description, and nothing once it is over", () => {
    const start = [ev(1, "user_prompt", { text: "go" }), tool(3, "a", "in_progress", { rawInput: { command: "bun test", description: "Lance les tests" } })];
    expect(doing(start, [])).toBe("Lance les tests");
    expect(doing([...start, tool(4, "a", "completed")], [])).toBe("");
    expect(doing([...start, ev(5, "user_prompt", { text: "next" })], [])).toBe(""); // left from an earlier turn
  });
  it("the first line a person last wrote, not what an agent or Maalem sent", () => {
    expect(lastAsked([ev(1, "user_prompt", { text: "\n tout est à revoir\nvraiment", by: "u1" }), ev(2, "user_prompt", { text: "sub", by: "agent:x" }), ev(3, "user_prompt", { text: "notice" })])).toBe("tout est à revoir");
    expect(lastAsked([])).toBe("");
  });
});
