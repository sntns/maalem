import { describe, expect, test } from "bun:test";
import type { SessionEvent } from "@maalem/protocol";
import { reactionsTo } from "./reactions.js";

const ev = (kind: string, data: unknown = {}): SessionEvent => ({ seq: 1, ts: 1, kind, data });
const update = (data: object) => ev("update", data);

describe("reactionsTo", () => {
  test("a turn ending refreshes the diff, checks the budgets and runs the checks", () => {
    expect(reactionsTo(ev("turn_end", { usage: null, quota: null }))).toEqual([{ do: "refresh_diff", delay: 400 }, { do: "check_budgets" }, { do: "run_checks" }, { do: "look_outside" }]);
  });
  test("a turn the agent took by itself ends like another: what it wrote has not been checked either", () => {
    expect(reactionsTo(ev("own_turn", { phase: "end" }))).toEqual(reactionsTo(ev("turn_end", {})));
    expect(reactionsTo(ev("own_turn", { phase: "start" }))).toEqual([]);
  });
  test("a file the agent wrote refreshes the diff only", () => {
    expect(reactionsTo(ev("fs_write", { path: "/w/a" }))).toEqual([{ do: "refresh_diff", delay: 400 }]);
    expect(reactionsTo(ev("delivery", { action: "merge", by: "u" }))).toEqual([{ do: "refresh_diff", delay: 400 }]); // less is left to land
  });
  test("queue events refresh the session list (the summary shows the queue length)", () => {
    for (const k of ["prompt_queued", "prompt_dequeued", "prompt_queue_moved"]) expect(reactionsTo(ev(k))).toEqual([{ do: "refresh_sessions" }]);
  });
  test("a usage update checks the budgets and nothing else", () => {
    expect(reactionsTo(update({ sessionUpdate: "usage_update", used: 1, size: 2 }))).toEqual([{ do: "check_budgets" }]);
  });
  test("a finished tool call refreshes the diff, later than a write", () => {
    expect(reactionsTo(update({ sessionUpdate: "tool_call_update", status: "completed" }))).toEqual([{ do: "refresh_diff", delay: 800 }]);
    expect(reactionsTo(update({ sessionUpdate: "tool_call_update", status: "in_progress" }))).toEqual([]);
  });
  test("chat chunks and states cause nothing", () => {
    expect(reactionsTo(update({ sessionUpdate: "agent_message_chunk" }))).toEqual([]);
    expect(reactionsTo(ev("state", { state: "idle" }))).toEqual([]);
    expect(reactionsTo(ev("user_prompt", { text: "x" }))).toEqual([]);
  });
  test("odd payloads are ignored, not thrown on", () => {
    expect(reactionsTo({ seq: 1, ts: 1, kind: "update", data: null })).toEqual([]);
    expect(reactionsTo({ seq: 1, ts: 1, kind: "update", data: "x" })).toEqual([]);
  });
});

test("what was done about a pull request's CI refreshes the list of sessions: a person may have to look", () => {
  expect(reactionsTo({ seq: 1, ts: 1, kind: "ci_followed", data: { did: "stopped" } })).toEqual([{ do: "refresh_sessions" }]);
});
