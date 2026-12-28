import { describe, expect, it } from "vitest";
import { expandPastes, isLargePaste, livePastes, nextPasteId, normalizePaste } from "./pastefold";
import { parseDraft, serializeDraft } from "./composerdraft";

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n");

describe("paste folding", () => {
  it("folds more than 30 lines or 3000 characters", () => {
    expect(isLargePaste(lines(30))).toBe(false);
    expect(isLargePaste(lines(31))).toBe(true);
    expect(isLargePaste("x".repeat(3001))).toBe(true);
  });
  it("keeps line ends as the field does", () => {
    expect(normalizePaste("a\r\nb\rc")).toBe("a\nb\nc");
  });
  it("replaces each token, once, by its text when sending", () => {
    const pastes = [
      { id: 1, token: "[P1]", text: "first" },
      { id: 2, token: "[P2]", text: "second" },
    ];
    expect(expandPastes("look [P1] and [P2], again [P1]", pastes)).toBe("look first and second, again [P1]");
    expect(expandPastes("edited [P", pastes)).toBe("edited [P");
  });
  it("keeps only the pastes still in the text, and numbers the next one", () => {
    const pastes = [
      { id: 1, token: "[P1]", text: "a" },
      { id: 3, token: "[P3]", text: "b" },
    ];
    expect(livePastes("only [P3]", pastes).map((p) => p.id)).toEqual([3]);
    expect(nextPasteId(pastes)).toBe(4);
    expect(nextPasteId([])).toBe(1);
  });
});

describe("stored drafts", () => {
  it("round-trips the text with the pastes it still holds", () => {
    const raw = serializeDraft({ text: "hi [P1]", pastes: [{ id: 1, token: "[P1]", text: "big" }, { id: 2, token: "[P2]", text: "gone" }] });
    expect(parseDraft(raw)).toEqual({ text: "hi [P1]", pastes: [{ id: 1, token: "[P1]", text: "big" }] });
  });
  it("stores nothing for an empty draft and refuses what is not one", () => {
    expect(serializeDraft({ text: "", pastes: [] })).toBeNull();
    expect(parseDraft(null)).toBeUndefined();
    expect(parseDraft("{bad json")).toBeUndefined();
    expect(parseDraft('{"text":3}')).toBeUndefined();
    expect(parseDraft('{"text":"a","pastes":[{"id":"x"}]}')).toEqual({ text: "a", pastes: [] });
  });
});
