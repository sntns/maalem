import type { SessionEvent } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import { atDraft, historyStep, keptText, promptHistory } from "./prompthistory";

const prompt = (seq: number, text: string, by?: string) => ({ seq, ts: 0, kind: "user_prompt", data: { text, ...(by ? { by } : {}) } }) as SessionEvent;
const other = (seq: number) => ({ seq, ts: 0, kind: "turn_end", data: {} }) as SessionEvent;

describe("promptHistory", () => {
  it("lists the person's prompts newest first, without repeats in a row", () => {
    expect(promptHistory([prompt(1, "a", "me"), other(2), prompt(3, "b", "me"), prompt(4, "b", "me"), prompt(5, "a", "me")], "me")).toEqual(["a", "b", "a"]);
  });
  it("leaves out someone else's prompts but keeps those with no author", () => {
    expect(promptHistory([prompt(1, "old"), prompt(2, "theirs", "you"), prompt(3, "mine", "me")], "me")).toEqual(["mine", "old"]);
  });
  it("skips empty prompts", () => {
    expect(promptHistory([prompt(1, "  ")], "me")).toEqual([]);
  });
});

describe("historyStep", () => {
  const entries = ["newest", "older"];
  it("goes back through the prompts, keeping the draft, and returns to it", () => {
    const one = historyStep(atDraft(), entries, "older", "my draft")!;
    expect(one).toEqual({ pos: { index: 0, draft: "my draft" }, text: "newest" });
    const two = historyStep(one.pos, entries, "older", "newest")!;
    expect(two.text).toBe("older");
    expect(historyStep(two.pos, entries, "older", "older")).toBeUndefined();
    const back = historyStep(two.pos, entries, "newer", "older (edited)")!;
    expect(back.text).toBe("newest");
    expect(historyStep(back.pos, entries, "newer", "newest")!.text).toBe("my draft");
  });
  it("leaving mid-recall keeps the person's own draft, not the old prompt on screen", () => {
    const step = historyStep(atDraft(), entries, "older", "unsent draft")!;
    expect(keptText(step.pos, step.text)).toBe("unsent draft");
    expect(keptText(atDraft(), "typed")).toBe("typed");
  });
  it("does nothing going forward from the draft, or back with no prompt", () => {
    expect(historyStep(atDraft(), entries, "newer", "x")).toBeUndefined();
    expect(historyStep(atDraft(), [], "older", "")).toBeUndefined();
  });
});
