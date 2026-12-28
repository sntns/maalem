import { CORE_SETTINGS } from "@maalem/protocol";
import { describe, expect, test } from "vitest";
import { otherSettings, placeOf, sectionOfSetting, settingsOfSection, WORKSPACE_SECTIONS, WORKSPACE_TABS } from "./workspacepage";

describe("workspace page", () => {
  test("a tab opens at its top, nothing or something unknown opens the first", () => {
    expect(placeOf(undefined)).toEqual({ tab: "general" });
    expect(placeOf("nope")).toEqual({ tab: "general" });
    for (const tab of WORKSPACE_TABS) expect(placeOf(tab)).toEqual({ tab });
  });

  test("links to the sections of before lead to the tab that holds them now", () => {
    const tabs = { overview: "general", repos: "general", start: "general", recipes: "general", preview: "general", messages: "autonomy", rules: "autonomy", security: "autonomy", checks: "checks", budgets: "checks", team: "team" };
    for (const [asked, tab] of Object.entries(tabs)) expect(placeOf(asked).tab, asked).toBe(tab);
    expect(placeOf("rules").place).toBe("rules");
    expect(placeOf("security").place).toBe("messages");
  });

  test("the key of a setting leads to its row, an extension's to the first tab", () => {
    expect(placeOf("agents.confinement")).toEqual({ tab: "autonomy", place: "agents.confinement" });
    expect(placeOf("budget.mode")).toEqual({ tab: "checks", place: "budget.mode" });
    expect(placeOf("ext.thing")).toEqual({ tab: "general", place: "ext.thing" });
  });

  test("every workspace setting of the core has one place on the page", () => {
    for (const d of CORE_SETTINGS.filter((x) => x.scopes.includes("workspace"))) expect(sectionOfSetting(d.key), d.key).toBeDefined();
    const named = Object.values(WORKSPACE_SECTIONS).flatMap((s) => [...s.settings] as string[]);
    expect(new Set(named).size).toBe(named.length);
    for (const k of named) expect(CORE_SETTINGS.some((d) => d.key === k), k).toBe(true);
  });

  test("a section's settings are the workspace-scoped ones it names, in its order; the rest is not lost", () => {
    const schema = [
      { key: "budget.mode", scopes: ["workspace"] },
      { key: "budget.session.cost", scopes: ["workspace"] },
      { key: "ui.theme", scopes: ["user"] },
      { key: "agents.confinement", scopes: ["application"] }, // not a workspace setting: left out
      { key: "ext.thing", scopes: ["workspace"] },
    ];
    expect(settingsOfSection("budgets", schema).map((d) => d.key)).toEqual(["budget.session.cost", "budget.mode"]);
    expect(settingsOfSection("messages", schema)).toEqual([]);
    expect(otherSettings(schema).map((d) => d.key)).toEqual(["ext.thing"]);
  });
});
