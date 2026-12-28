import { describe, expect, test } from "bun:test";
import { foldTurnsSeen } from "./turns.js";

const ev = (kind: string, data: unknown) => ({ kind, data });
const seen = (seqs: number[], by: string, back = false) => ev("turns_seen", { seqs, by, ...(back ? { seen: false } : {}) });

describe("foldTurnsSeen", () => {
  test("the turns a person marked seen, and only theirs", () => {
    const log = [seen([3, 5], "ada"), seen([7], "bob")];
    expect([...foldTurnsSeen(log, "ada")].sort()).toEqual([3, 5]);
    expect([...foldTurnsSeen(log, "bob")]).toEqual([7]);
  });
  test("marking a turn to review again undoes it; the last word wins", () => {
    expect([...foldTurnsSeen([seen([3, 5], "ada"), seen([3], "ada", true)], "ada")]).toEqual([5]);
    expect([...foldTurnsSeen([seen([3], "ada", true), seen([3], "ada")], "ada")]).toEqual([3]);
  });
  test("ignores other kinds and entries it cannot read", () => {
    const log = [ev("turn_changes", { seqs: [1], by: "ada" }), ev("turns_seen", null), ev("turns_seen", { by: "ada" }), ev("turns_seen", { seqs: [2, "x", -1, 4.5], by: "ada" }), ev("turns_seen", { seqs: [9] })];
    expect([...foldTurnsSeen(log, "ada")]).toEqual([2]);
  });
});
