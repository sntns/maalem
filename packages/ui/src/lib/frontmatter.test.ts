import { describe, expect, it } from "vitest";
import { fenceFrontMatter } from "./frontmatter";

describe("front matter", () => {
  it("becomes a YAML block", () => expect(fenceFrontMatter("---\nname: x\ntags:\n  - a\n---\n# T\n")).toBe("~~~yaml\nname: x\ntags:\n  - a\n~~~\n# T\n"));
  it("leaves a text that only opens on a rule, or has a rule further down", () => {
    for (const s of ["---\nJust prose\n---\n", "# T\n---\nk: v\n---\n", "---\nk: v\n"]) expect(fenceFrontMatter(s)).toBe(s);
  });
  it("cannot be closed from inside", () => expect(fenceFrontMatter("---\nk: ~~~~\n---").startsWith("~~~~~yaml\n")).toBe(true));
});
