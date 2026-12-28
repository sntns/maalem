import { describe, expect, test } from "vitest";
import { parentOf, sessionTree } from "./sessiontree";

const s = (id: string, parentId?: string) => ({ id, ...(parentId ? { parentId } : {}) });
const shape = (list: ReturnType<typeof s>[]) => sessionTree(list).map((r) => `${"  ".repeat(r.depth)}${r.session.id}`);

describe("sessionTree", () => {
  test("puts each sub-session right under its parent, keeping the given order otherwise", () => {
    expect(shape([s("c2", "p"), s("a"), s("p"), s("g", "c1"), s("c1", "p")])).toEqual(["a", "p", "  c2", "  c1", "    g"]);
  });
  test("a sub-session whose parent is not in the list stays where it was, at the top", () => {
    expect(shape([s("x"), s("c", "gone"), s("y")])).toEqual(["x", "c", "y"]);
  });
  test("a loop in the parents never hangs nor drops a session", () => {
    expect(shape([s("a", "b"), s("b", "a"), s("z")])).toEqual(["a", "b", "z"]);
    expect(sessionTree([s("a", "a")])).toEqual([{ session: s("a", "a"), depth: 0 }]);
  });
});

describe("parentOf", () => {
  test("finds the parent among the sessions given, nothing otherwise", () => {
    const all = [s("p"), s("c", "p"), s("o", "gone")];
    expect(parentOf(all[1]!, all)?.id).toBe("p");
    expect(parentOf(all[2]!, all)).toBeUndefined();
    expect(parentOf(all[0]!, all)).toBeUndefined();
  });
});
