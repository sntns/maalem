import { resolveSetting, SETTING_PRECEDENCE, type SettingDef, type SettingLayers, type SettingScope, type SettingValue } from "@maalem/protocol";

/** Where a setting's value comes from, as the settings page and the workspace page show it. */
export type SettingOrigin = SettingScope | "default";

/**
 * The tab where a setting is changed when it is not settable on `tab`: the most specific scope it accepts
 * (workspace before application before user), the workspace only when one is open. `tab` itself when it accepts it.
 */
export function editScopeFor(def: SettingDef, tab: SettingScope, hasWorkspace: boolean): SettingScope {
  if (def.scopes.includes(tab)) return tab;
  const order: SettingScope[] = ["workspace", "application", "user"];
  return order.find((s) => def.scopes.includes(s) && (s !== "workspace" || hasWorkspace)) ?? def.scopes[0] ?? tab;
}

/** The settings a tab cannot change: shown read-only there, with a way to the tab that can. */
export const settingsElsewhere = (defs: SettingDef[], tab: SettingScope): SettingDef[] => defs.filter((d) => !d.scopes.includes(tab));

/** What applies when `scope` sets nothing: the value of the scopes below it, and which one gives it. */
export function inheritedBelow(def: SettingDef, scope: SettingScope, layers: SettingLayers): { value: SettingValue; from: SettingOrigin } {
  const below: SettingLayers = {};
  for (const s of SETTING_PRECEDENCE.slice(SETTING_PRECEDENCE.indexOf(scope) + 1)) below[s] = layers[s];
  return resolveSetting(def, below);
}
