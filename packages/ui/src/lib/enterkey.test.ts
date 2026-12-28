import { describe, expect, it } from "vitest";
import { enterAction } from "./enterkey";

const enter = (patch: Partial<Parameters<typeof enterAction>[0]> = {}) => ({ key: "Enter", altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, isComposing: false, keyCode: 13, ...patch });

describe("Enter in the message field", () => {
  it("sends with a keyboard; Option or Shift make a new line", () => {
    expect(enterAction(enter(), false)).toBe("send");
    expect(enterAction(enter({ altKey: true }), false)).toBe("newline");
    expect(enterAction(enter({ shiftKey: true }), false)).toBe("newline");
    expect(enterAction(enter({ metaKey: true }), false)).toBe("send");
  });
  it("is a new line on a touch screen, unless Ctrl or ⌘ is held", () => {
    expect(enterAction(enter(), true)).toBe("newline");
    expect(enterAction(enter({ ctrlKey: true }), true)).toBe("send");
  });
  it("leaves other keys and a composition under way alone", () => {
    expect(enterAction(enter({ key: "a" }), false)).toBeUndefined();
    expect(enterAction(enter({ isComposing: true }), false)).toBeUndefined();
  });
});
