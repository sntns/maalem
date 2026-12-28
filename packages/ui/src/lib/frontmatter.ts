/**
 * The header of a document between `---` lines (YAML front matter). Markdown knows nothing of it (a rule, then its last line
 * made a title): it is shown as the YAML it is. Only at the very start, closed, and beginning with a `key:`, so that a text
 * which merely opens on a rule stays as written.
 */
const HEADER = /^\uFEFF?---[ \t]*\r?\n(?=[\w"'][^\r\n:]*:(\s|$))([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

export function fenceFrontMatter(text: string): string {
  const m = HEADER.exec(text);
  if (!m) return text;
  const yaml = m[2]!;
  // longer than any run of tildes inside, so the header cannot close it
  const fence = "~".repeat(Math.max(3, ...(yaml.match(/~+/g) ?? []).map((t) => t.length + 1)));
  return `${fence}yaml\n${yaml}\n${fence}\n${text.slice(m[0].length)}`;
}
