import { describe, expect, it } from "vitest";
import { enabledPreviewKeys, rowOfViews } from "./previewtabs";

const ALL = ["services", "web", "api", "ext:android:android"];
describe("enabledPreviewKeys", () => {
  it("keeps the row to the code when nothing is chosen", () => {
    expect(enabledPreviewKeys("", ALL)).toEqual([]);
    expect(enabledPreviewKeys(undefined, ALL)).toEqual([]);
  });
  it("keeps the listed ones, in the usual order", () => {
    expect(enabledPreviewKeys("ext:android:android, web", ALL)).toEqual(["web", "ext:android:android"]);
  });
  it("ignores a view that is gone", () => {
    expect(enabledPreviewKeys("gone,web", ALL)).toEqual(["web"]);
  });
});

describe("rowOfViews", () => {
  const of = (o: Partial<Parameters<typeof rowOfViews>[0]>) => rowOfViews({ setting: "", all: ALL, mine: ALL, asked: [], ...o });
  it("names every view in More when the workspace chose nothing", () => {
    expect(of({})).toEqual({ row: [], more: ALL, added: [] });
    expect(of({ asked: ["web"] })).toEqual({ row: ["web"], more: ["services", "api", "ext:android:android"], added: ["web"] });
  });
  it("puts what the workspace chose in the row, and names the others in More", () => {
    expect(of({ setting: "api,web" })).toEqual({ row: ["web", "api"], more: ["services", "ext:android:android"], added: [] });
  });
  it("adds what the session's agent asked for, at its usual place", () => {
    expect(of({ setting: "api", asked: ["services"] })).toEqual({ row: ["services", "api"], more: ["web", "ext:android:android"], added: ["services"] });
  });
  it("shows a member nothing the daemon refuses them, asked for or not", () => {
    const mine = ["services", "web", "api"];
    expect(of({ mine, asked: ["ext:android:android"] })).toEqual({ row: [], more: mine, added: [] });
    // a workspace that chose only such views: none for a member, the others stay reachable
    expect(of({ mine, setting: "ext:android:android" })).toEqual({ row: [], more: mine, added: [] });
  });
});
