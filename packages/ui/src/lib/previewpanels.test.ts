import { describe, expect, test } from "vitest";
import { askedPanels, keepChosen, readChosen, usefulPreviewKeys, viewToShow } from "./previewpanels";

const keys = ["services", "web", "artifacts", "ext:terminal:terminal"];

describe("useful preview panels", () => {
  test("hides idle ones and empty artifacts", () => {
    expect(usefulPreviewKeys(keys, { hidden: ["services", "web"], shown: [] }, () => false)).toEqual(["ext:terminal:terminal"]);
  });
  test("keeps what the agent asked for", () => {
    expect(usefulPreviewKeys(keys, { hidden: ["services"], shown: ["artifacts", "web"] }, () => false)).toEqual(["web", "artifacts", "ext:terminal:terminal"]);
  });
  test("shows nothing the daemon has not vouched for while it has not answered", () => {
    expect(usefulPreviewKeys(keys, undefined, () => false)).toEqual([]);
    // artifacts are known on the page itself
    expect(usefulPreviewKeys(keys, undefined, () => true)).toEqual(["artifacts"]);
  });
  test("with the daemon's list of panels that have content, only those, plus what the agent asked for", () => {
    expect(usefulPreviewKeys(keys, { hidden: ["services"], shown: [], useful: ["web"] }, () => false)).toEqual(["web"]);
    expect(usefulPreviewKeys(keys, { hidden: [], shown: ["ext:terminal:terminal"], useful: [] }, () => true)).toEqual(["artifacts", "ext:terminal:terminal"]);
    expect(usefulPreviewKeys(keys, { hidden: ["web"], shown: [], useful: ["web"] }, () => false)).toEqual([]);
  });
  test("an older daemon without that list: whatever it did not report idle", () => {
    expect(usefulPreviewKeys(keys, { hidden: ["services"], shown: [] }, () => false)).toEqual(["web", "ext:terminal:terminal"]);
  });
});

describe("what the preview shows for a session", () => {
  test("the first view with something to show without a choice, the first of the row when none has", () => {
    expect(viewToShow({ row: keys, more: [], useful: ["web", "artifacts"], choice: undefined })).toBe("web");
    expect(viewToShow({ row: ["api"], more: keys, useful: ["web"], choice: undefined })).toBe("web");
    expect(viewToShow({ row: ["web", "services"], more: [], useful: [], choice: undefined })).toBe("web");
    expect(viewToShow({ row: [], more: [], useful: [], choice: undefined })).toBe("services");
  });
  test("the view chosen, useful or not, in the row or in More, unless the person has no such view", () => {
    expect(viewToShow({ row: ["web"], more: ["ext:terminal:terminal"], useful: ["web"], choice: "ext:terminal:terminal" })).toBe("ext:terminal:terminal");
    expect(viewToShow({ row: ["services", "web"], more: [], useful: ["web"], choice: "ext:vm:vm" })).toBe("web");
  });
  test("what the agent asked for is read from the log, the last word on each view winning", () => {
    const ev = (seq: number, panel: string, action: string) => ({ seq, ts: 1, kind: "preview", data: { panel, action } });
    expect(askedPanels([ev(1, "web", "show"), ev(2, "api", "show"), ev(3, "web", "hide"), { seq: 4, ts: 1, kind: "turn_end", data: null }])).toEqual(["api"]);
    expect(askedPanels([ev(1, "web", "hide"), ev(2, "web", "show")])).toEqual(["web"]);
  });
  test("the choices are kept per session, the oldest leave first, and what cannot be read is no choice", () => {
    let all: Record<string, string> = {};
    for (let i = 0; i < 120; i++) all = keepChosen(all, `s${i}`, "web");
    expect(Object.keys(all)).toHaveLength(100);
    expect(all.s0).toBeUndefined();
    expect(keepChosen({ a: "web", b: "api" }, "a", undefined)).toEqual({ b: "api" });
    expect(readChosen({ getItem: () => '{"a":"web","b":3}' })).toEqual({ a: "web" });
    expect(readChosen({ getItem: () => "no" })).toEqual({});
  });
});
