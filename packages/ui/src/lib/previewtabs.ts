/** Setting `preview.tabs` (workspace scope): the views always in the row of tabs of a session, comma-separated; empty = none, they are all in "More". */
export const enabledPreviewKeys = (setting: string | undefined, all: string[]): string[] => {
  const wanted = (setting ?? "").split(",").map((k) => k.trim());
  return all.filter((k) => wanted.includes(k));
};

/**
 * The views of a session, cut in two: the row of tabs and "More". Only the workspace's choice and what the session's agent asked for
 * count, never what happens to run. `mine`: those this person may use (the daemon refuses the others to a member).
 */
export function rowOfViews(o: { setting: string | undefined; all: string[]; mine: string[]; asked: string[] }): { row: string[]; more: string[]; /** In the row only because the agent asked. */ added: string[] } {
  const chosen = enabledPreviewKeys(o.setting, o.all);
  const row = o.mine.filter((k) => chosen.includes(k) || o.asked.includes(k));
  return { row, more: o.mine.filter((k) => !row.includes(k)), added: row.filter((k) => !chosen.includes(k)) };
}
