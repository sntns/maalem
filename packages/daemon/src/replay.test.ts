import { describe, expect, test } from "bun:test";
import type { SessionEvent } from "@maalem/protocol";
import { earlierBatches, olderBatches, replayBatches } from "./replay.js";

const ev = (seq: number, data: unknown = {}, kind = "update"): SessionEvent => ({ seq, ts: seq, kind, data }) as SessionEvent;
const commands = (seq: number) => ev(seq, { update: { sessionUpdate: "available_commands_update", availableCommands: [] } });
const seqs = (batches: { list: SessionEvent[] }[]) => batches.map((b) => b.list.map((e) => e.seq));

describe("replayBatches", () => {
  test("cuts by size, in order, and says how many events follow", () => {
    const log = [1, 2, 3, 4, 5].map((n) => ev(n, { text: "x".repeat(100) }));
    const out = replayBatches(log, 0, { max: 400 });
    expect(seqs(out)).toEqual([[1, 2], [3, 4], [5]]);
    expect(out.map((b) => b.left)).toEqual([3, 1, 0]);
  });
  test("only sends what comes after the cursor, and nothing when there is nothing", () => {
    const log = [ev(1), ev(2), ev(3)];
    expect(seqs(replayBatches(log, 2))).toEqual([[3]]);
    expect(replayBatches(log, 3)).toEqual([]);
  });
  test("an event larger than a batch goes alone", () => {
    const out = replayBatches([ev(1), ev(2, { text: "x".repeat(500) }), ev(3)], 0, { max: 100 });
    expect(seqs(out)).toEqual([[1], [2], [3]]);
  });
  test("keeps only the latest list of commands", () => {
    expect(seqs(replayBatches([commands(1), ev(2), commands(3), ev(4)], 0))).toEqual([[2, 3, 4]]);
  });
});

const prompt = (seq: number) => ev(seq, { text: "do it" }, "user_prompt");
const call = (seq: number) => ev(seq, { update: { sessionUpdate: "tool_call" } });
const answer = (seq: number, size = 1000) => ev(seq, { update: { sessionUpdate: "agent_message_chunk", content: { text: "x".repeat(size) } } });
const flat = (batches: { list: SessionEvent[] }[]) => seqs(batches).flat();

describe("a first load", () => {
  const log = [prompt(1), answer(2), prompt(3), answer(4), call(5), answer(6), prompt(7), answer(8)];

  test("leaves out what was done in the older conversation, never what was said, and says from where it is whole", () => {
    const done = (seq: number) => ev(seq, { update: { sessionUpdate: "tool_call_update", content: "x".repeat(1000) } });
    const long = [prompt(1), call(2), done(3), answer(4, 10), prompt(5), answer(6), call(7), done(8), prompt(9), answer(10)];
    const out = replayBatches(long, 0, { recent: 4000 });
    expect(flat(out)).toEqual([1, 2, 4, 5, 6, 7, 8, 9, 10]);
    expect(out[0]!.from).toBe(5);
    expect(flat(earlierBatches(long, out[0]!.from!))).toEqual([3]);
  });
  test("a few long results do not make the messages before them disappear", () => {
    const out = replayBatches([prompt(1), answer(2, 20), prompt(3), answer(4, 20), prompt(5), call(6), ev(7, { sessionUpdate: "tool_call_update", content: "x".repeat(9000) }), answer(8, 20)], 0, { recent: 2000 });
    expect(flat(out).filter((n) => [1, 2, 3, 4, 5, 8].includes(n))).toEqual([1, 2, 3, 4, 5, 8]);
  });
  test("an older answer comes as one event, at the place of its last piece; what a subagent said waits", () => {
    const piece = (seq: number, text: string, o = {}) => ev(seq, { sessionUpdate: "agent_message_chunk", messageId: "m", content: { type: "text", text }, ...o });
    const long = [prompt(1), piece(2, "Bon"), piece(3, "jour"), piece(4, " !", { messageId: "n" }), piece(5, "sub", { parentToolCallId: "t" }), prompt(6), answer(7, 3000), prompt(8), answer(9)];
    const out = replayBatches(long, 0, { recent: 3500 }).flatMap((b) => b.list);
    expect(out.map((e) => e.seq)).toEqual([1, 3, 4, 6, 7, 8, 9]);
    expect((out[1]!.data as { content: { text: string } }).content.text).toBe("Bonjour");
    expect(flat(earlierBatches(long, 6))).toEqual([5]);
  });
  test("an imported past comes with what was said in it, and whole when asked", () => {
    const past = [prompt(1), call(2), ev(3, { sessionUpdate: "tool_call_update", content: "x".repeat(5000) }), answer(4, 10)];
    const long = [ev(1, { entries: past, earlier: 2 }, "imported"), prompt(2), answer(3, 2000), prompt(4), answer(5, 2000)];
    const out = replayBatches(long, 0, { recent: 3000 }).flatMap((b) => b.list);
    expect(out.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(out[0]!.data).toMatchObject({ earlier: 2, reduced: true, entries: [{ seq: 1 }, { seq: 2 }, { seq: 4 }] });
    expect(earlierBatches(long, 4).flatMap((b) => b.list)[0]!.data).toEqual(long[0]!.data);
  });
  test("the figures of an older compaction are sent", () => {
    const compact = ev(3, { sessionUpdate: "tool_call_update", toolCallId: "c", toolName: "compact", rawOutput: { preTokens: 9, postTokens: 1 } });
    expect(flat(replayBatches([prompt(1), call(2), compact, prompt(4), ev(5, { sessionUpdate: "tool_call_update", content: "x".repeat(900) }), prompt(6), answer(7)], 0, { recent: 1200 }))).toContain(3);
  });
  test("cuts inside a turn that weighs more than the budget, at a tool call", () => {
    const thought = (seq: number, size: number) => ev(seq, { sessionUpdate: "agent_thought_chunk", content: { text: "x".repeat(size) } });
    const long = [prompt(1), thought(2, 5000), call(3), answer(4), call(5), answer(6)];
    const out = replayBatches(long, 0, { recent: 2500 });
    expect(out[0]!.from).toBe(3);
    expect(flat(out)).toEqual([1, 3, 4, 5, 6]);
  });
  test("sends a short session whole, and a catch up too", () => {
    expect(replayBatches(log, 0, { recent: 100_000 })[0]!.from).toBeUndefined();
    const after = replayBatches(log, 1, { recent: 100 });
    expect(flat(after)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(after[0]!.from).toBeUndefined();
  });
});

describe("the end first", () => {
  const long = [prompt(1), ev(2, { sessionUpdate: "tool_call", title: "c".repeat(300), rawInput: { command: "x".repeat(2000) }, _meta: { claudeCode: { toolName: "Bash" } } }), ev(3, { sessionUpdate: "tool_call_update", content: "x".repeat(3000) }), answer(4, 10), ev(5, { sessionUpdate: "usage_update", used: 1, size: 2, cost: { amount: 1 }, _meta: { big: "x".repeat(500) } }), prompt(6), answer(7, 3000), prompt(8), answer(9)];

  test("a tail load is the end alone, and says that the rest follows", () => {
    const out = replayBatches(long, 0, { recent: 4500, tail: true });
    expect(flat(out)).toEqual([6, 7, 8, 9]);
    expect(out[0]).toMatchObject({ from: 6, fill: true });
  });
  test("the older part comes in its short form, and whole when asked", () => {
    const older = olderBatches(long, 6).flatMap((b) => b.list);
    expect(older.map((e) => e.seq)).toEqual([1, 2, 4, 5]);
    expect(older[1]!.data).toEqual({ sessionUpdate: "tool_call", title: "c".repeat(80), toolName: "Bash" });
    expect(older[3]!.data).toEqual({ sessionUpdate: "usage_update", used: 1, size: 2, cost: { amount: 1 } });
    expect(flat(earlierBatches(long, 6))).toEqual([2, 3, 5]);
  });
  test("a short log owes nothing", () => {
    expect(replayBatches([prompt(1), answer(2)], 0, { recent: 3500, tail: true })[0]!.fill).toBeUndefined();
  });
});
