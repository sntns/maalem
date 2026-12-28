import { CORE_SETTINGS, type SettingDef } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import { editScopeFor, inheritedBelow, settingsElsewhere } from "./settingscope";

const def = (key: string): SettingDef => CORE_SETTINGS.find((d) => d.key === key)!;
const mode = def("sessions.defaultMode");

describe("editScopeFor", () => {
  it("keeps the tab when the setting accepts it", () => {
    expect(editScopeFor(mode, "application", true)).toBe("application");
    expect(editScopeFor(def("ui.theme"), "user", false)).toBe("user");
  });
  it("points a user-tab reader to the workspace tab when a workspace is open", () => {
    expect(editScopeFor(mode, "user", true)).toBe("workspace");
  });
  it("points to the application tab when no workspace is open", () => {
    expect(editScopeFor(mode, "user", false)).toBe("application");
  });
  it("points to the user tab for a personal setting seen elsewhere", () => {
    expect(editScopeFor(def("ui.theme"), "workspace", true)).toBe("user");
  });
  it("points to the workspace tab even without a workspace when it is the only scope", () => {
    expect(editScopeFor(def("preview.tabs"), "user", false)).toBe("workspace");
  });
});

describe("settingsElsewhere", () => {
  it("lists what a tab cannot change, so the user tab shows the default permission mode", () => {
    const keys = settingsElsewhere(CORE_SETTINGS, "user").map((d) => d.key);
    expect(keys).toContain("sessions.defaultMode");
    expect(keys).not.toContain("ui.theme");
    expect(keys).not.toContain("sessions.defaultAgent");
  });
});

describe("inheritedBelow", () => {
  it("gives the default when nothing below is set", () => {
    expect(inheritedBelow(mode, "workspace", {})).toEqual({ value: "default", from: "default" });
  });
  it("gives the application's value below the workspace, ignoring the workspace's own", () => {
    expect(inheritedBelow(mode, "workspace", { application: { "sessions.defaultMode": "auto" }, workspace: { "sessions.defaultMode": "plan" } })).toEqual({ value: "auto", from: "application" });
  });
  it("ignores a layer the setting does not accept", () => {
    expect(inheritedBelow(mode, "workspace", { user: { "sessions.defaultMode": "auto" } })).toEqual({ value: "default", from: "default" });
  });
  it("counts the user layer below the workspace for a setting that has one", () => {
    expect(inheritedBelow(def("sessions.defaultAgent"), "workspace", { user: { "sessions.defaultAgent": "x" }, application: { "sessions.defaultAgent": "y" } })).toEqual({ value: "x", from: "user" });
  });
  it("has nothing below the application but the default", () => {
    expect(inheritedBelow(mode, "application", { application: { "sessions.defaultMode": "auto" } })).toEqual({ value: "default", from: "default" });
  });
});
