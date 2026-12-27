import { describe, expect, it } from "vitest";
import { isDark } from "./theme";

describe("isDark", () => {
  it("follows the system only when asked to", () => {
    expect(isDark("dark", false)).toBe(true);
    expect(isDark("light", true)).toBe(false);
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
  });
});
