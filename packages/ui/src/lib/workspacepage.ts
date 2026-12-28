/**
 * The Workspace page: what holds for every session of the workspace, in four tabs. No session and no files here (a session's files are
 * in the session; a repository's own folder is browsed from its section). Pure, tested.
 */
export const WORKSPACE_TABS = ["general", "autonomy", "checks", "team"] as const;
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

/** The sections of a tab, in the page's order. `settings` are the workspace settings a section shows with `SettingRow`, in that order. */
export const WORKSPACE_SECTIONS = {
  repos: { tab: "general", settings: [] },
  start: { tab: "general", settings: ["sessions.defaultAgent", "sessions.defaultMode", "sessions.resumeOnStart"] },
  recipes: { tab: "general", settings: [] },
  preview: { tab: "general", settings: ["preview.tabs"] },
  workspace: { tab: "general", settings: [] },
  messages: { tab: "autonomy", settings: ["ci.follow", "coordination.delivery", "agents.confinement"] },
  rules: { tab: "autonomy", settings: [] },
  checks: { tab: "checks", settings: [] },
  when: { tab: "checks", settings: ["checks.runOnTurnEnd", "checks.requireForMerge"] },
  budgets: { tab: "checks", settings: ["budget.session.cost", "budget.weekly.cost", "budget.warnAt", "budget.mode"] },
} as const satisfies Record<string, { tab: WorkspaceTab; settings: readonly string[] }>;
export type WorkspaceSection = keyof typeof WORKSPACE_SECTIONS;

/** Names the page answered to when it had one section per subject: links kept somewhere still lead to the right place. */
const OLD: Record<string, WorkspaceSection> = { security: "messages" };

const sectionKeys = Object.keys(WORKSPACE_SECTIONS) as WorkspaceSection[];
/** The section that holds a setting (`undefined`: none names it). */
export const sectionOfSetting = (key: string): WorkspaceSection | undefined => sectionKeys.find((s) => (WORKSPACE_SECTIONS[s].settings as readonly string[]).includes(key));

/**
 * Where a view of the page leads: `asked` is a tab, a section (`rules`), or the key of a setting (`agents.confinement`).
 * `place` is what to bring into view (nothing for a tab: it opens at its top). Anything unknown opens the first tab.
 */
export function placeOf(asked: string | undefined): { tab: WorkspaceTab; place?: string } {
  if (!asked) return { tab: "general" };
  const tab = WORKSPACE_TABS.find((x) => x === asked);
  if (tab) return { tab };
  const section = OLD[asked] ?? sectionKeys.find((s) => s === asked);
  if (section) return { tab: WORKSPACE_SECTIONS[section].tab, place: section };
  const holder = sectionOfSetting(asked);
  return { tab: holder ? WORKSPACE_SECTIONS[holder].tab : "general", ...(asked.includes(".") ? { place: asked } : {}) };
}

type Def = { key: string; scopes: readonly string[] };
/** The definitions of a section's settings that this workspace can hold, in the section's order. */
export function settingsOfSection<D extends Def>(section: WorkspaceSection, schema: readonly D[]): D[] {
  return WORKSPACE_SECTIONS[section].settings.flatMap((k) => schema.filter((d) => d.key === k && d.scopes.includes("workspace")));
}
/** The workspace settings no section names (an extension's): shown at the end of the first tab. */
export const otherSettings = <D extends Def>(schema: readonly D[]): D[] => schema.filter((d) => d.scopes.includes("workspace") && !sectionOfSetting(d.key));
