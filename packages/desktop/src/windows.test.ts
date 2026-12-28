import { describe, expect, test } from "bun:test";
import { besideWindow, placeWindow, readWindows, searchOf, windowShowing, writeWindows, type SavedWindow } from "./windows.js";

const HERE = "http://127.0.0.1:4317";
const main = { x: 0, y: 25, width: 1512, height: 920 };
const second = { x: 1512, y: 0, width: 1920, height: 1080 };
const win = (search: string, o: Partial<SavedWindow> = {}): SavedWindow => ({ search, bounds: { x: 10, y: 40, width: 1000, height: 700 }, ...o });

describe("which window", () => {
  test("only the workspace and the daemon of the app's own page count", () => {
    expect(searchOf(`${HERE}/?x=1&d=mac&w=a#token=secret`, HERE)).toBe("?w=a&d=mac");
    expect(searchOf(`${HERE}/`, HERE)).toBe("");
    for (const url of ["https://github.com/?w=a", `${HERE}/api/file?w=a`, "http://127.0.0.1:4318/?w=a", "", "about:blank", "data:text/html,x"]) expect(searchOf(url, HERE)).toBeUndefined();
  });
  test("a workspace already open is found, whatever else its address says; another daemon's is another window", () => {
    const open = [{ window: 1, url: `${HERE}/?w=a` }, { window: 2, url: `${HERE}/?pick=1&w=b` }, { window: 3, url: "" }];
    expect(windowShowing(open, `${HERE}/?w=b`, HERE)).toBe(2);
    expect(windowShowing(open, `${HERE}/?w=c`, HERE)).toBeUndefined();
    expect(windowShowing(open, `${HERE}/?w=a&d=mac`, HERE)).toBeUndefined();
    expect(windowShowing([{ window: 1, url: `${HERE}/` }], `${HERE}/`, HERE)).toBeUndefined();
    expect(windowShowing(open, "https://evil.test/?w=a", HERE)).toBeUndefined();
  });
});

describe("the windows of the last run", () => {
  test("come back as they were, in the same order, each workspace once", () => {
    const list = [win("?w=a", { maximized: true }), win("?w=b", { fullScreen: true })];
    expect(readWindows(writeWindows("local", list), "local")).toEqual(list);
    expect(readWindows(writeWindows("local", [...list, win("?w=a")]), "local")).toHaveLength(2);
  });
  test("another daemon's, a damaged file and anything that is not a window are ignored", () => {
    expect(readWindows(writeWindows("local", [win("?w=a")]), "https://far")).toEqual([]);
    for (const text of ["", "{", "null", "[]", '{"daemon":"local","windows":3}']) expect(readWindows(text, "local")).toEqual([]);
    const odd = [null, { search: 3 }, { search: "?w=a" }, { search: "?w=a", bounds: { x: "0", y: 0, width: 1, height: 1 } }, win("?w=ok&evil=1#x")];
    expect(readWindows(JSON.stringify({ daemon: "local", windows: odd }), "local").map((w) => w.search)).toEqual(["?w=ok"]);
  });
  test("never more than a dozen", () => {
    expect(readWindows(JSON.stringify({ daemon: "l", windows: Array.from({ length: 50 }, (_, i) => win(`?w=${i}`)) }), "l")).toHaveLength(12);
  });
});

describe("where a window goes back", () => {
  test("as it was on a display that is still there, the second one included, even a little over an edge", () => {
    for (const b of [{ x: 100, y: 60, width: 900, height: 700 }, { x: 1700, y: 20, width: 1200, height: 800 }, { x: -300, y: 60, width: 900, height: 700 }]) expect(placeWindow(b, [main, second])).toEqual(b);
  });
  test("in the middle of the main display when its own is gone, or when its top is out of reach", () => {
    expect(placeWindow({ x: 1700, y: 20, width: 1000, height: 800 }, [main])).toEqual({ x: 256, y: 85, width: 1000, height: 800 });
    expect(placeWindow({ x: 100, y: -700, width: 1000, height: 800 }, [main])).toEqual({ x: 256, y: 85, width: 1000, height: 800 });
  });
  test("no larger than the display, no smaller than usable", () => {
    expect(placeWindow({ x: 5000, y: 0, width: 4000, height: 3000 }, [main])).toEqual({ x: 0, y: 25, width: 1512, height: 920 });
    expect(placeWindow({ x: 50, y: 50, width: 1, height: 1 }, [main])).toMatchObject({ width: 480, height: 360 });
    expect(placeWindow({ x: 1, y: 2, width: 3, height: 4 }, [])).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });
  test("a new one beside the one in front, on its display", () => {
    expect(besideWindow({ x: 100, y: 60, width: 900, height: 700 }, [main, second])).toEqual({ x: 128, y: 88, width: 900, height: 700 });
    expect(besideWindow({ x: 1712, y: 300, width: 1700, height: 770 }, [main, second])).toEqual({ x: 1512, y: 0, width: 1700, height: 770 });
  });
});
