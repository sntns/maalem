import { describe, expect, it } from "bun:test";
import { browserMayGo, browserMayUse, browserTitle, draggedRatio, opensInBrowser, paneLayout, popupStays } from "./browser.js";
import { readWindows, writeWindows } from "./windows.js";

describe("which links open in the app's browser window", () => {
  it("Claude's pages", () => {
    for (const url of ["https://claude.ai/artifacts/abc", "https://claude.ai/code/artifact/abc", "https://claude.site/artifacts/abc", "https://www.claude.ai/"]) expect(opensInBrowser(url)).toBe(true);
  });
  it("nothing else, lookalikes included", () => {
    for (const url of ["https://github.com/x", "https://claude.ai.example.com/", "https://notclaude.ai/", "https://claude.ai@example.com/", "http://claude.ai/x", "file:///etc/passwd", "claude://x", "not a url"])
      expect(opensInBrowser(url)).toBe(false);
  });
});

describe("inside the browser window", () => {
  it("keeps sign-in popups and Claude's own, sends the rest to the system's browser", () => {
    expect(popupStays("https://accounts.google.com/o/oauth2/auth")).toBe(true);
    expect(popupStays("about:blank")).toBe(true);
    expect(popupStays("https://claude.ai/login")).toBe(true);
    expect(popupStays("https://github.com/x")).toBe(false);
  });
  it("follows secure redirects only", () => {
    expect(browserMayGo("https://sso.example.com/saml")).toBe(true);
    expect(browserMayGo("http://127.0.0.1:4317/")).toBe(false);
    expect(browserMayGo("file:///etc/passwd")).toBe(false);
  });
  it("says whose page is on screen", () => {
    expect(browserTitle("https://claude.ai/artifacts/abc", "Report")).toBe("claude.ai — Report");
    expect(browserTitle("https://sso.example.com/x", "claude.ai")).toBe("sso.example.com — claude.ai");
    expect(browserTitle("about:blank", "")).toBe("Maalem");
  });
  it("only lets Claude's pages write to the clipboard", () => {
    expect(browserMayUse("clipboard-sanitized-write", "https://claude.ai/x")).toBe(true);
    expect(browserMayUse("clipboard-sanitized-write", "https://example.com/")).toBe(false);
    expect(browserMayUse("clipboard-read", "https://claude.ai/x")).toBe(false);
    expect(browserMayUse("media", "https://claude.ai/x")).toBe(false);
  });
});

describe("the pane beside the app's page", () => {
  it("takes the right of the window, its page under its bar", () => {
    const at = paneLayout(1400, 900, 0.42);
    expect(at.app + at.pane.width).toBe(1400);
    expect(at.pane).toEqual({ x: at.app, y: 0, width: 588, height: 900 });
    expect(at.page).toEqual({ x: at.app + 5, y: 40, width: 583, height: 860 });
  });
  it("leaves the app its desktop layout while there is room", () => {
    expect(paneLayout(1400, 900, 0.9).app).toBe(768);
    expect(paneLayout(900, 700, 0.9).app).toBe(540);
  });
  it("follows the edge that is dragged", () => {
    expect(draggedRatio(800, 100, 1400)).toBeCloseTo(0.5);
    expect(draggedRatio(-500, 100, 1400)).toBe(0.9);
  });
  it("comes back at the next start, on a page of Claude's only", () => {
    const bounds = { x: 0, y: 0, width: 1400, height: 900 };
    const read = (browser: string) => readWindows(writeWindows("d", [{ search: "?w=a", bounds, browser, ratio: 0.3 }]), "d")[0]!;
    expect(read("https://claude.ai/artifacts/x")).toMatchObject({ browser: "https://claude.ai/artifacts/x", ratio: 0.3 });
    expect(read("https://example.com/").browser).toBeUndefined();
  });
});
