import { describe, expect, test } from "vitest";
import { keepChosen, offeredPreview, readChosen, usefulPreviewKeys } from "./previewpanels";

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
  test("the first useful panel without a choice, the services when none is", () => {
    expect(offeredPreview(keys, ["web", "artifacts"], undefined)).toEqual({ keys: ["web", "artifacts"], sub: "web" });
    expect(offeredPreview(keys, [], undefined)).toEqual({ keys: ["services"], sub: "services" });
    expect(offeredPreview(["web"], [], undefined).sub).toBe("web");
  });
  test("the panel chosen stays offered and shown, useful or not, unless the workspace does not have it", () => {
    expect(offeredPreview(keys, ["web"], "ext:terminal:terminal")).toEqual({ keys: ["web", "ext:terminal:terminal"], sub: "ext:terminal:terminal" });
    expect(offeredPreview(["services", "web"], ["web"], "ext:vm:vm")).toEqual({ keys: ["web"], sub: "web" });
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
