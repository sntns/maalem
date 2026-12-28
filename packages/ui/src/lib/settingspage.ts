import type { SettingDef, SettingScope } from "@maalem/protocol";

/**
 * The Settings page: a person's preferences and the whole installation, in groups. What a workspace sets is on the Workspace page
 * (`lib/workspacepage.ts`). Pure, tested.
 */
export type SettingsTab = "user" | "application";
export const SETTINGS_TABS: SettingsTab[] = ["user", "application"];

/** The groups of a tab in the page's order, with their settings. A setting no group names goes to `other` (the extensions' do). */
const GROUPS: Record<SettingsTab, Record<string, string[]>> = {
  user: {
    appearance: ["ui.language", "ui.theme", "ui.zoom", "ui.codeFontFamily"],
    work: ["ui.notifications", "review.autoOpen", "review.tree", "sessions.defaultAgent"],
  },
  application: {
    newSessions: ["sessions.defaultAgent", "sessions.defaultMode"],
    autonomy: ["ci.follow", "coordination.delivery", "coordination.remote", "agents.confinement"],
    checks: ["checks.runOnTurnEnd", "checks.requireForMerge"],
    budgets: ["budget.session.cost", "budget.weekly.cost", "budget.warnAt", "budget.mode"],
    updates: ["update.autoCheck", "update.prerelease"],
  },
};
export type SettingsGroup = "appearance" | "work" | "newSessions" | "autonomy" | "checks" | "budgets" | "updates" | "other";

/** The groups of a tab with the settings of `schema` it holds, empty ones left out. */
export function groupsOf(tab: SettingsTab, schema: readonly SettingDef[]): { key: SettingsGroup; items: SettingDef[] }[] {
  const here = schema.filter((d) => d.scopes.includes(tab));
  const named = Object.entries(GROUPS[tab]).map(([key, keys]) => ({ key: key as SettingsGroup, items: keys.flatMap((k) => here.filter((d) => d.key === k)) }));
  const known = new Set(Object.values(GROUPS[tab]).flat());
  return [...named, { key: "other" as const, items: here.filter((d) => !known.has(d.key)) }].filter((g) => g.items.length);
}

/** Where a search finds a setting: one entry per place it can be set, the person's own first. */
export function foundIn(scope: SettingScope, schema: readonly SettingDef[], matches: (d: SettingDef) => boolean): SettingDef[] {
  return schema.filter((d) => d.scopes.includes(scope) && matches(d));
}
