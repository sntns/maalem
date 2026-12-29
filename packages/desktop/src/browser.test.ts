import { describe, expect, it } from "bun:test";
import { browserMayGo, browserMayUse, browserTitle, opensInBrowser, popupStays } from "./browser.js";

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
