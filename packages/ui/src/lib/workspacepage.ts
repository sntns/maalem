/**
 * The Workspace page: what holds for every session of the workspace, one section per subject. No session and no files here
 * (a session's files are in the session; a repository's own folder is browsed from its section). Pure, tested.
 */
export type WorkspaceSection = "overview" | "repos" | "start" | "recipes" | "messages" | "rules" | "checks" | "budgets" | "security" | "preview" | "team";

/** In the page's order. `settings` are the workspace settings the section shows with the generic editor, in that order. */
export const WORKSPACE_SECTIONS: { key: WorkspaceSection; settings?: string[] }[] = [
  { key: "overview" },
  { key: "repos" },
  { key: "start", settings: ["sessions.defaultAgent", "sessions.resumeOnStart"] },
  { key: "recipes" },
  { key: "messages", settings: ["coordination.delivery"] },
  { key: "rules" },
  { key: "checks", settings: ["checks.runOnTurnEnd", "checks.requireForMerge"] },
  { key: "budgets", settings: ["budget.session.cost", "budget.weekly.cost", "budget.warnAt", "budget.mode"] },
  { key: "security", settings: ["agents.confinement"] },
  { key: "preview" },
  { key: "team" },
];

/** The section a view asks for; anything else opens the overview, and so does "team", which is a page of its own. */
export const sectionOf = (asked: string | undefined): WorkspaceSection => (asked === "team" ? undefined : WORKSPACE_SECTIONS.find((s) => s.key === asked)?.key) ?? "overview";

/** The definitions of a section's settings that this workspace can hold, in the section's order. */
export function settingsOfSection<D extends { key: string; scopes: readonly string[] }>(section: WorkspaceSection, schema: readonly D[]): D[] {
  const keys = WORKSPACE_SECTIONS.find((s) => s.key === section)?.settings ?? [];
  return keys.flatMap((k) => schema.filter((d) => d.key === k && d.scopes.includes("workspace")));
}
