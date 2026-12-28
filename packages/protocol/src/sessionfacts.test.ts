import { describe, expect, test } from "bun:test";
import { foldGrantedMode, foldSessionFacts } from "./sessionfacts.js";

let seq = 0;
const ev = (kind: string, data: unknown) => ({ seq: ++seq, ts: seq, kind, data });

describe("foldSessionFacts", () => {
  test("an empty log says nothing", () => {
    expect(foldSessionFacts([])).toEqual({});
  });
  test("the latest event of each fact wins", () => {
    const f = foldSessionFacts([
      ev("session_created", { acpSessionId: "a1" }), ev("mode", { mode: "default" }), ev("titled", { title: "first", source: "prompt" }), ev("state", { state: "idle" }),
      ev("mode", { mode: "plan" }), ev("titled", { title: "agent title", source: "agent" }), ev("state", { state: "working" }), ev("session_created", { acpSessionId: "a2" }),
    ]);
    expect(f).toEqual({ title: "agent title", mode: "plan", acpSessionId: "a2", state: "working" });
  });
  test("a person's rename counts as a title, in order with the others", () => {
    expect(foldSessionFacts([ev("titled", { title: "first", source: "prompt" }), ev("renamed", { from: "first", to: "mine", by: "u" })]).title).toBe("mine");
    expect(foldSessionFacts([ev("renamed", { from: "x", to: "mine", by: "u" }), ev("titled", { title: "later", source: "agent" })]).title).toBe("later");
  });
  test("an undefined mode does not erase the known one", () => {
    expect(foldSessionFacts([ev("mode", { mode: "plan" }), ev("mode", {})]).mode).toBe("plan");
  });
  test("odd payloads and unknown kinds are skipped", () => {
    expect(foldSessionFacts([ev("titled", null), ev("mode", "x"), ev("state", { state: 3 }), ev("session_created", {}), ev("whatever", { title: "t" })])).toEqual({});
  });
});

describe("foldSessionFacts: parent", () => {
  test("a spawned session names its parent", () => {
    expect(foldSessionFacts([ev("spawned", { parent: "p1", by: "agent:p1", onBehalfOf: "u1", key: "k" })]).parent).toBe("p1");
    expect(foldSessionFacts([ev("spawned", { parent: 3 })]).parent).toBeUndefined();
  });
});

describe("foldGrantedMode", () => {
  test("only a person's grant counts; the agent's own mode changes and the default do not", () => {
    expect(foldGrantedMode([ev("mode", { mode: "bypassPermissions" }), ev("update", { sessionUpdate: "current_mode_update", currentModeId: "auto" })])).toBeUndefined();
  });
  test("the latest grant wins, so a stricter choice lowers it", () => {
    const log = [ev("mode_granted", { mode: "bypassPermissions", by: "admin", via: "create" }), ev("mode_granted", { mode: "default", by: "admin", via: "config" })];
    expect(foldGrantedMode(log)).toMatchObject({ mode: "default", by: "admin" });
    expect(foldGrantedMode(log.slice(0, 1))).toMatchObject({ mode: "bypassPermissions", by: "admin" });
  });
  test("a grant without a person or a mode is skipped", () => {
    expect(foldGrantedMode([ev("mode_granted", { mode: "auto", by: "a", via: "config" }), ev("mode_granted", { mode: "default" }), ev("mode_granted", { by: "x" })])).toMatchObject({ mode: "auto", by: "a" });
  });
});

describe("foldGrantedMode: only people grant", () => {
  test("a grant written in an agent's name is skipped, the person's before it stands", () => {
    const log = [ev("mode_granted", { mode: "auto", by: "admin", via: "config", ownerAdmin: true }), ev("mode_granted", { mode: "bypassPermissions", by: "agent:p1", via: "create" })];
    expect(foldGrantedMode(log)).toEqual({ mode: "auto", by: "admin", ownerAdmin: true });
  });
  test("it says whether the owner was an admin when it was granted (absent: not known, so not)", () => {
    expect(foldGrantedMode([ev("mode_granted", { mode: "auto", by: "admin", via: "config" })])).toEqual({ mode: "auto", by: "admin", ownerAdmin: false });
  });
});
