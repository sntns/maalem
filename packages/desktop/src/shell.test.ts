import { describe, expect, it } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { mayUse, pairedService, readShellConfig, staysInApp, viewFor, writeShellConfig } from "./shell.js";

const dir = () => mkdtempSync(path.join(os.tmpdir(), "maalem-shell-"));

describe("what a page may use of the machine", () => {
  const own = ["https://maalem.dev", "http://127.0.0.1:4317"];
  const audio = { mediaTypes: ["audio"], requestingUrl: "http://127.0.0.1:4317/?w=1" };
  it("the microphone, for the app's own pages", () => {
    expect(mayUse("media", audio, own)).toBe(true);
    expect(mayUse("media", { ...audio, requestingUrl: "https://maalem.dev/" }, own)).toBe(true);
  });
  it("writing to the clipboard for its own pages only, never reading it", () => {
    const page = { requestingUrl: "https://maalem.dev/" };
    expect(mayUse("clipboard-sanitized-write", page, own)).toBe(true);
    expect(mayUse("clipboard-sanitized-write", { requestingUrl: "http://127.0.0.1:5173/" }, own)).toBe(false);
    expect(mayUse("clipboard-read", page, own)).toBe(false);
  });
  it("nothing for a previewed app or a published page, no camera, nothing else", () => {
    expect(mayUse("media", { ...audio, requestingUrl: "http://127.0.0.1:5173/" }, own)).toBe(false);
    expect(mayUse("media", { ...audio, requestingUrl: "about:srcdoc" }, own)).toBe(false);
    expect(mayUse("media", { mediaTypes: ["audio"] }, own)).toBe(false);
    expect(mayUse("media", { ...audio, mediaTypes: ["audio", "video"] }, own)).toBe(false);
    expect(mayUse("media", { ...audio, mediaTypes: [] }, own)).toBe(false);
    expect(mayUse("geolocation", audio, own)).toBe(false);
  });
});

describe("what the app is here", () => {
  it("runs a daemon unless told not to, and keeps the choice", () => {
    const d = dir();
    expect(readShellConfig(d)).toEqual({ daemon: true });
    writeShellConfig(d, { daemon: false, view: "local" });
    expect(readShellConfig(d)).toEqual({ daemon: false, view: "local" });
  });
  it("shows the service once the daemon is paired with it, unless the person chose", () => {
    expect(viewFor({ daemon: true }, false)).toBe("local");
    expect(viewFor({ daemon: true }, true)).toBe("hosted");
    expect(viewFor({ daemon: true, view: "local" }, true)).toBe("local");
    expect(viewFor({ daemon: false, view: "local" }, false)).toBe("hosted"); // there is no local page without a daemon
  });
  it("reads the pairing the daemon saved", () => {
    const d = dir();
    expect(pairedService(d)).toBeUndefined();
    writeFileSync(path.join(d, "relay.json"), "{}");
    expect(pairedService(d)).toBeUndefined();
    writeFileSync(path.join(d, "relay.json"), JSON.stringify({ url: "https://relay.example/", token: "t" }));
    expect(pairedService(d)).toBe("https://relay.example");
  });
});

describe("what stays in the window", () => {
  const own = ["https://maalem.dev", "http://127.0.0.1:4317"];
  it("its own pages and GitHub's sign-in", () => {
    expect(staysInApp("https://maalem.dev/", "http://127.0.0.1:4317/", own)).toBe(true);
    expect(staysInApp("https://maalem.dev/", "https://github.com/login/oauth/authorize?x=1", own)).toBe(true);
    expect(staysInApp("https://github.com/login", "https://github.com/sessions/two-factor/app", own)).toBe(true);
  });
  it("sends the rest to the browser", () => {
    expect(staysInApp("https://maalem.dev/", "https://github.com/o/r/pull/1", own)).toBe(false);
    expect(staysInApp("https://maalem.dev/", "https://example.com/login", own)).toBe(false);
    expect(staysInApp("https://github.com/login", "https://evil.example/", own)).toBe(false);
  });
});
