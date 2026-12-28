import { describe, expect, test } from "vitest";
import { keepSelected, pick, startDraft } from "./selection";

const list = [{ id: "r", reviewOf: "a" }, { id: "a" }, { id: "b" }];

describe("which session the window shows", () => {
  test("a selection that is still listed stays; a missing one gives way to the first non-reviewer", () => {
    expect(keepSelected({ selectedId: "b", drafting: false }, list).selectedId).toBe("b");
    expect(keepSelected({ selectedId: "gone", drafting: false }, list).selectedId).toBe("a");
    expect(keepSelected({ selectedId: null, drafting: false }, list).selectedId).toBe("a");
    expect(keepSelected({ selectedId: null, drafting: false }, []).selectedId).toBeNull();
  });
  test("the session of the last visit is taken once listed, then forgotten", () => {
    expect(keepSelected({ selectedId: null, drafting: false, wanted: "b" }, list)).toEqual({ selectedId: "b", drafting: false, wanted: undefined });
    expect(keepSelected({ selectedId: null, drafting: false, wanted: "b" }, [])).toEqual({ selectedId: null, drafting: false, wanted: "b" });
  });
  test("starting a draft selects nothing, and nothing is picked for the person while it lasts", () => {
    const s = startDraft();
    expect(s).toEqual({ selectedId: null, drafting: true, wanted: undefined });
    expect(keepSelected(s, list)).toEqual({ selectedId: null, drafting: true, wanted: undefined });
  });
  test("picking a session ends the draft, and the list then keeps it", () => {
    const s = pick("b");
    expect(s).toEqual({ selectedId: "b", drafting: false, wanted: undefined });
    expect(keepSelected(s, list).selectedId).toBe("b");
  });
});
