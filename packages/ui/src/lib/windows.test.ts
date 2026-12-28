import { describe, expect, test } from "vitest";
import { reachable, windowKey, windowsIn, windowUrl } from "./windows";

describe("windows", () => {
  test("the other pages' workspaces are read from the locks, never this page's nor anybody else's locks", () => {
    const locks = [{ name: "maalem-window/me/" + windowKey("a") }, { name: "maalem-window/p2/" + windowKey("b") }, { name: "maalem-window/p3/" + windowKey("a", "mac") }, { name: "other" }, {}];
    expect([...windowsIn(locks, "me")]).toEqual(["/b", "mac/a"]);
  });
  test("two windows on the same workspace: the other one counts", () => {
    expect(windowsIn([{ name: `maalem-window/me/${windowKey("a")}` }, { name: `maalem-window/p2/${windowKey("a")}` }], "me").has(windowKey("a"))).toBe(true);
  });
  test("the address names the workspace, and the daemon through the hosted service", () => {
    expect(windowUrl("https://maalem.dev", "a b")).toBe("https://maalem.dev/?w=a+b");
    expect(windowUrl("https://maalem.dev", "a", "mac")).toBe("https://maalem.dev/?w=a&d=mac");
  });
  test("a browser can only bring forward a window it opened, or was opened by, that still shows the workspace", () => {
    const w = (key: string, closed = false) => ({ name: `maalem ${key}`, closed }) as Window;
    const barred = Object.defineProperty({ closed: false }, "name", { get: () => { throw new Error("another site"); } }) as Window;
    expect(reachable("/a", [null, barred, w("/b"), w("/a")])).toBe(true);
    expect(reachable("/a", [w("/a", true), w("/b")])).toBe(false);
  });
});
