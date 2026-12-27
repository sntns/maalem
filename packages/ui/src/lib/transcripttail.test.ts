import { describe, expect, test } from "vitest";
import { tailStart, turnsToShow } from "./transcripttail";

const u = { kind: "item", item: { kind: "user" } };
const a = { kind: "item", item: { kind: "agent" } };
const t = { kind: "tools" };

describe("tailStart", () => {
  const blocks = [u, a, t, u, a, u, t, a, u, a];
  test("shows everything when the session is short", () => {
    expect(tailStart(blocks, 4)).toEqual({ start: 0, hiddenTurns: 0 });
    expect(tailStart(blocks, 10)).toEqual({ start: 0, hiddenTurns: 0 });
  });
  test("starts at the Nth user message from the end", () => {
    expect(tailStart(blocks, 2)).toEqual({ start: 5, hiddenTurns: 2 });
    expect(tailStart(blocks, 1)).toEqual({ start: 8, hiddenTurns: 3 });
  });
  test("no user message at all: nothing is hidden", () => {
    expect(tailStart([a, t, a], 1)).toEqual({ start: 0, hiddenTurns: 0 });
  });
});

describe("turnsToShow", () => {
  const blocks = [a, u, a, t, u, a, u, t, a, u, a];
  test("counts the turns from the one holding the block to the end", () => {
    expect(turnsToShow(blocks, 10)).toBe(1);
    expect(turnsToShow(blocks, 7)).toBe(2);
    expect(turnsToShow(blocks, 2)).toBe(4);
  });
  test("a block before the first message needs every turn", () => {
    expect(turnsToShow(blocks, 0)).toBe(Number.MAX_SAFE_INTEGER);
  });
  test("what it returns draws the block", () => {
    for (let i = 0; i < blocks.length; i++) expect(tailStart(blocks, turnsToShow(blocks, i)).start).toBeLessThanOrEqual(i);
  });
});
