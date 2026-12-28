/**
 * The composer's two menus, as in Claude Code: `/` at the start of the field lists the agent's commands, `@` anywhere looks for a file
 * of the session's worktree. Pure: what is being typed, what matches, what goes in the field.
 */

export interface AgentCommand {
  name: string;
  description?: string;
  /** What the command expects after its name, when it takes something. */
  hint?: string;
}

/** The commands as the agent announced them (ACP `available_commands_update`): anything malformed is left out. */
export function parseCommands(raw: unknown): AgentCommand[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c: unknown): AgentCommand[] => {
    if (!c || typeof c !== "object") return [];
    const o = c as { name?: unknown; description?: unknown; input?: { hint?: unknown } | null };
    const name = typeof o.name === "string" ? o.name.replace(/^\//, "").trim() : "";
    if (!name || /\s/.test(name)) return [];
    const hint = typeof o.input?.hint === "string" && o.input.hint.trim() ? o.input.hint.trim() : undefined;
    return [{ name, ...(typeof o.description === "string" && o.description ? { description: o.description } : {}), ...(hint ? { hint } : {}) }];
  });
}

/** What the person is typing for a menu: the kind, the text after the sign, and the part of the field that the choice replaces. */
export interface MenuQuery {
  kind: "command" | "file";
  query: string;
  from: number;
  to: number;
}

/** The menu the caret is in, if any: `/word` as the very start of the field, `@word` at the start of a word. */
export function menuAt(text: string, caret: number): MenuQuery | undefined {
  const before = text.slice(0, caret);
  const cmd = /^\/(\S*)$/.exec(before);
  if (cmd && !/^\S/.test(text.slice(caret))) return { kind: "command", query: cmd[1]!, from: 0, to: caret };
  const at = /(^|\s)@(\S*)$/.exec(before);
  if (at && !/^\S/.test(text.slice(caret))) return { kind: "file", query: at[2]!, from: caret - at[2]!.length - 1, to: caret };
  return undefined;
}

/**
 * How well `query` matches `target` as a subsequence (letters in order, gaps allowed), ignoring case; undefined = no match. More for
 * letters in a row, at the start of a word or path segment, and in the file's own name; less for a long target.
 */
export function fuzzyScore(query: string, target: string): number | undefined {
  if (!query) return 0;
  const q = query.toLowerCase();
  const s = target.toLowerCase();
  const base = s.lastIndexOf("/") + 1;
  let score = 0;
  let j = 0;
  let prev = -2;
  for (let i = 0; i < s.length && j < q.length; i++) {
    if (s[i] !== q[j]) continue;
    let gain = 1;
    if (i === prev + 1) gain += 3;
    if (i === 0 || "/-_. ".includes(s[i - 1]!)) gain += 4;
    if (i >= base) gain += 2;
    score += gain;
    prev = i;
    j++;
  }
  if (j < q.length) return undefined;
  if (s.slice(base).startsWith(q)) score += 10;
  return score - target.length * 0.01;
}

/** Best matches first, at most `limit`; an empty query keeps the given order. */
export function fuzzyFilter<T>(items: readonly T[], query: string, key: (item: T) => string, limit = 50): T[] {
  if (!query) return items.slice(0, limit);
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const score = fuzzyScore(query, key(item));
    if (score !== undefined) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.item);
}

/**
 * What a choice puts in the field, followed by a space so the person can go on typing: the command, or the path kept after its `@` as
 * Claude Code writes a mention (quoted when it holds a space, or the mention would stop there).
 */
export const commandText = (c: AgentCommand) => `/${c.name} `;
export const fileText = (path: string) => (/\s/.test(path) ? `@"${path}" ` : `@${path} `);

/** The next row in a menu of `count` rows, wrapping around. */
export const moveIn = (index: number, count: number, step: 1 | -1) => (count ? (index + step + count) % count : 0);
