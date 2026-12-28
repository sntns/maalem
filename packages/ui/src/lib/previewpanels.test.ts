import { describe, expect, test } from "vitest";
import { usefulPreviewKeys } from "./previewpanels";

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
