import { describe, expect, it } from "vitest";
import { fitTabs, type TabRoom } from "./tabfit";

const row = (o: Partial<TabRoom> = {}): TabRoom => ({ widths: [100, 100, 100, 100], separator: 1, gap: 10, more: 40, always: false, room: 1000, ...o });

describe("fitTabs", () => {
  it("shows every tab, without More, when there is room", () => {
    expect(fitTabs(row({ room: 430 }))).toEqual([true, true, true, true]);
  });
  it("sends the last ones to More, whose own width counts", () => {
    expect(fitTabs(row({ room: 429 }))).toEqual([true, true, true, false]); // 3 × 100 + 40 + 3 gaps = 370
    expect(fitTabs(row({ room: 369 }))).toEqual([true, true, false, false]);
  });
  it("keeps room for More when it holds other views anyway", () => {
    expect(fitTabs(row({ room: 430, always: true }))).toEqual([true, true, true, false]);
    expect(fitTabs(row({ room: 480, always: true }))).toEqual([true, true, true, true]);
  });
  it("counts the separator only while a tab stands after it", () => {
    expect(fitTabs(row({ widths: [100, 100], separatorBefore: 1, room: 221 }))).toEqual([true, true]);
    expect(fitTabs(row({ widths: [100, 100], separatorBefore: 1, room: 220 }))).toEqual([true, false]);
    expect(fitTabs(row({ widths: [100, 100, 100], separatorBefore: 2, room: 260 }))).toEqual([true, true, false]);
  });
  it("a view the agent asked for stays, the last of the others gives way", () => {
    expect(fitTabs(row({ room: 429, keep: [false, false, false, true] }))).toEqual([true, true, false, true]);
  });
  it("never removes the first, however narrow the window", () => {
    expect(fitTabs(row({ room: 10, keep: [true, true, true, true] }))).toEqual([true, false, false, false]);
  });
});
