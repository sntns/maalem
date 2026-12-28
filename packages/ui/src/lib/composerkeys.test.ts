import { describe, expect, it } from "vitest";
import { continueList, enterAction, onFirstLine, onLastLine } from "./composerkeys";

describe("enterAction", () => {
  it("sends on Enter on a desktop, Shift or Alt + Enter is a new line", () => {
    expect(enterAction({ key: "Enter" }, false)).toBe("send");
    expect(enterAction({ key: "Enter", shiftKey: true }, false)).toBe("default");
    expect(enterAction({ key: "Enter", altKey: true }, false)).toBe("default");
  });
  it("is a new line on a phone, where the button sends", () => {
    expect(enterAction({ key: "Enter" }, true)).toBe("default");
  });
  it("Ctrl/⌘ + Enter sends everywhere", () => {
    for (const mobile of [false, true]) {
      expect(enterAction({ key: "Enter", ctrlKey: true }, mobile)).toBe("send");
      expect(enterAction({ key: "Enter", metaKey: true }, mobile)).toBe("send");
    }
  });
  it("never sends during an input method's composition", () => {
    expect(enterAction({ key: "Enter", isComposing: true }, false)).toBe("default");
    expect(enterAction({ key: "Enter", keyCode: 229 }, false)).toBe("default");
    expect(enterAction({ key: "Enter", ctrlKey: true, isComposing: true }, false)).toBe("default");
  });
  it("leaves other keys alone", () => {
    expect(enterAction({ key: "a" }, false)).toBe("default");
  });
});

describe("caret lines", () => {
  it("tells the first and the last line", () => {
    expect(onFirstLine("", 0)).toBe(true);
    expect(onFirstLine("ab\ncd", 2)).toBe(true);
    expect(onFirstLine("ab\ncd", 3)).toBe(false);
    expect(onLastLine("ab\ncd", 3)).toBe(true);
    expect(onLastLine("ab\ncd", 2)).toBe(false);
  });
});

describe("continueList", () => {
  const at = (text: string) => continueList(text, text.length);
  it("numbers the next item, with the same separator and indent", () => {
    expect(at("1. one")).toEqual({ insert: "\n2. " });
    expect(at("  9) nine")).toEqual({ insert: "\n  10) " });
    expect(at("intro\n3. three")).toEqual({ insert: "\n4. " });
  });
  it("repeats a bullet", () => {
    expect(at("- a")).toEqual({ insert: "\n- " });
    expect(at("    * b")).toEqual({ insert: "\n    * " });
    expect(at("+ c")).toEqual({ insert: "\n+ " });
  });
  it("starts an unticked task after a task", () => {
    expect(at("- [x] done")).toEqual({ insert: "\n- [ ] " });
    expect(at("- [ ] todo")).toEqual({ insert: "\n- [ ] " });
  });
  it("ends the list on an empty item, removing its marker", () => {
    expect(at("- a\n- ")).toEqual({ removeFrom: 4 });
    expect(at("1. a\n  2. ")).toEqual({ removeFrom: 5 });
    expect(at("- [ ] ")).toEqual({ removeFrom: 0 });
  });
  it("does nothing outside a list, in the middle of a line or over a selection", () => {
    expect(at("plain")).toBeUndefined();
    expect(at("**bold**")).toBeUndefined();
    expect(at("1.5 is a number")).toBeUndefined();
    expect(at("-dash")).toBeUndefined();
    expect(continueList("- abc", 3)).toBeUndefined();
    expect(continueList("- abc", 2, 5)).toBeUndefined();
  });
  it("works on a line that is not the last one, with only blanks after the caret", () => {
    expect(continueList("- a\nnext", 3)).toEqual({ insert: "\n- " });
    expect(continueList("- a  ", 3)).toEqual({ insert: "\n- " });
  });
});
