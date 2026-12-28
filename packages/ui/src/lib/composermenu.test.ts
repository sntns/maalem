import { describe, expect, it } from "vitest";
import { commandText, fileText, fuzzyFilter, fuzzyScore, menuAt, moveIn, parseCommands } from "./composermenu";

describe("parseCommands", () => {
  it("keeps names, descriptions and input hints, and drops what is malformed", () => {
    expect(
      parseCommands([
        { name: "review", description: "Review a PR", input: { hint: "PR number" } },
        { name: "/compact", description: "", input: null },
        { name: "two words" },
        { description: "no name" },
        "junk",
      ]),
    ).toEqual([{ name: "review", description: "Review a PR", hint: "PR number" }, { name: "compact" }]);
    expect(parseCommands(undefined)).toEqual([]);
  });
});

describe("menuAt", () => {
  it("opens the commands on / at the very start of the field", () => {
    expect(menuAt("/", 1)).toEqual({ kind: "command", query: "", from: 0, to: 1 });
    expect(menuAt("/rev", 4)).toEqual({ kind: "command", query: "rev", from: 0, to: 4 });
  });
  it("not after a space, elsewhere in the text, or with the caret inside a word", () => {
    expect(menuAt("/review ", 8)).toBeUndefined();
    expect(menuAt("see /tmp", 8)).toBeUndefined();
    expect(menuAt("/review", 3)).toBeUndefined();
  });
  it("opens the files on @ at the start of a word", () => {
    expect(menuAt("look at @src/ma", 15)).toEqual({ kind: "file", query: "src/ma", from: 8, to: 15 });
    expect(menuAt("@", 1)).toEqual({ kind: "file", query: "", from: 0, to: 1 });
    expect(menuAt("me@example.com", 14)).toBeUndefined();
    expect(menuAt("@a b", 4)).toBeUndefined();
  });
});

describe("fuzzy matching", () => {
  it("matches letters in order, ignoring case", () => {
    expect(fuzzyScore("cmp", "Composer.vue")).toBeDefined();
    expect(fuzzyScore("xyz", "Composer.vue")).toBeUndefined();
    expect(fuzzyScore("", "anything")).toBe(0);
  });
  it("ranks the file's own name and letters in a row first", () => {
    const files = ["src/components/other/Comp.ts", "packages/ui/src/components/Composer.vue", "docs/compose-notes.md", "src/c/o/m/p/x.ts"];
    expect(fuzzyFilter(files, "composer", (f) => f)[0]).toBe("packages/ui/src/components/Composer.vue");
    expect(fuzzyFilter(files, "comp", (f) => f).at(-1)).toBe("src/c/o/m/p/x.ts");
  });
  it("keeps the order with an empty query, and caps the list", () => {
    expect(fuzzyFilter(["b", "a", "c"], "", (s) => s, 2)).toEqual(["b", "a"]);
  });
});

describe("what goes in the field", () => {
  it("is the command or the mention, then a space", () => {
    expect(commandText({ name: "review" })).toBe("/review ");
    expect(fileText("src/a.ts")).toBe("@src/a.ts ");
    expect(fileText("docs/my notes.md")).toBe('@"docs/my notes.md" ');
  });
  it("moves round the menu", () => {
    expect(moveIn(0, 3, -1)).toBe(2);
    expect(moveIn(2, 3, 1)).toBe(0);
    expect(moveIn(0, 0, 1)).toBe(0);
  });
});
