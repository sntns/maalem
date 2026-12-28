import { CORE_SETTINGS, type SettingDef } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import { foundIn, groupsOf, SETTINGS_TABS } from "./settingspage";

const ext: SettingDef = { key: "git.pollSeconds", label: "", description: "", category: "Git", scopes: ["application", "user"], type: "number", default: 4, min: 2, max: 120 };
const schema = [...CORE_SETTINGS, ext];

describe("settings page", () => {
  it("shows every setting of a tab once, the extensions' last", () => {
    for (const tab of SETTINGS_TABS) {
      const shown = groupsOf(tab, schema).flatMap((g) => g.items.map((d) => d.key));
      expect(shown.toSorted()).toEqual(schema.filter((d) => d.scopes.includes(tab)).map((d) => d.key).toSorted());
      expect(groupsOf(tab, schema).at(-1)).toEqual({ key: "other", items: [ext] });
    }
  });
  it("puts every core setting in a named group, and draws no empty group", () => {
    for (const tab of SETTINGS_TABS) expect(groupsOf(tab, CORE_SETTINGS).map((g) => g.key)).not.toContain("other");
    expect(groupsOf("user", [ext]).map((g) => g.key)).toEqual(["other"]);
  });
  it("a search finds every setting, those only a workspace sets included", () => {
    const all = (["user", "application", "workspace"] as const).flatMap((s) => foundIn(s, schema, () => true).map((d) => d.key));
    expect([...new Set(all)].toSorted()).toEqual(schema.map((d) => d.key).toSorted());
    expect(foundIn("workspace", schema, (d) => d.key === "preview.tabs")).toHaveLength(1);
  });
});
