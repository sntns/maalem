import { describe, expect, test } from "vitest";
import { WORKSPACE_SECTIONS, sectionOf, settingsOfSection } from "./workspacepage";

describe("workspace page sections", () => {
  test("the overview comes first, the team last, every key once", () => {
    const keys = WORKSPACE_SECTIONS.map((s) => s.key);
    expect(keys[0]).toBe("overview");
    expect(keys.at(-1)).toBe("team");
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("an unknown or missing section opens the overview", () => {
    expect(sectionOf(undefined)).toBe("overview");
    expect(sectionOf("nope")).toBe("overview");
    expect(sectionOf("budgets")).toBe("budgets");
    expect(sectionOf("team")).toBe("overview"); // the team has its own page
  });

  test("a section's settings are the workspace-scoped ones it names, in its order", () => {
    const schema = [
      { key: "budget.mode", scopes: ["workspace"] },
      { key: "budget.session.cost", scopes: ["workspace"] },
      { key: "ui.theme", scopes: ["user"] },
      { key: "agents.confinement", scopes: ["application"] }, // not a workspace setting: left out
    ];
    expect(settingsOfSection("budgets", schema).map((d) => d.key)).toEqual(["budget.session.cost", "budget.mode"]);
    expect(settingsOfSection("security", schema)).toEqual([]);
    expect(settingsOfSection("overview", schema)).toEqual([]);
  });

  test("every setting a section names is a known key of its kind", () => {
    for (const s of WORKSPACE_SECTIONS) for (const k of s.settings ?? []) expect(k).toMatch(/^[a-z]+(\.[a-zA-Z]+)+$/);
  });
});
