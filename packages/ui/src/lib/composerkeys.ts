/**
 * What the composer's keys do, as in Claude Code's field: pure decisions, the component only carries them out.
 */

export interface KeyLike {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * Enter in the composer. A desktop sends on Enter and goes to the line on Shift (or Alt) + Enter; a phone's keyboard has no Shift worth
 * the name, so Enter is a new line there and the button sends. Ctrl/⌘ + Enter sends everywhere. During an input method's composition
 * (Japanese, Chinese, accents on some keyboards; keyCode 229 on older browsers) Enter picks the candidate: it is never ours.
 * `default` = let the browser do what it does (a new line, which the list continuation may still shape).
 */
export function enterAction(e: KeyLike, mobile: boolean): "send" | "default" {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return "default";
  if (e.ctrlKey || e.metaKey) return "send";
  if (e.shiftKey || e.altKey || mobile) return "default";
  return "send";
}

/** The caret is on the first line of the text (Up then recalls an older prompt instead of moving the caret). */
export const onFirstLine = (text: string, caret: number) => !text.slice(0, caret).includes("\n");
/** The caret is on the last line of the text. */
export const onLastLine = (text: string, caret: number) => !text.slice(caret).includes("\n");

/** What a new line typed at the caret should do to a Markdown list. */
export type ListStep =
  /** Insert this at the caret (a new line and the next item's marker). */
  | { insert: string }
  /** The item is empty: the list ends, the marker from `from` to the caret goes (no new line). */
  | { removeFrom: number };

const ITEM = /^(\s*)(?:(\d{1,9})([.)])|([-*+]))(\s+)(\[[ xX]\]\s+)?(.*)$/;

/**
 * List continuation when a new line is typed: `3. ` → `4. ` (or `3) ` → `4) `), `- ` `* ` `+ ` repeat, a task item `- [x] ` gives
 * `- [ ] `, all at the same indent. An item with nothing after its marker ends the list instead. Only when the caret is at the end of
 * the line's content and nothing is selected: splitting a line in the middle stays an ordinary new line. Undefined = nothing to do.
 */
export function continueList(text: string, start: number, end = start): ListStep | undefined {
  if (start !== end) return undefined;
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nl = text.indexOf("\n", start);
  const lineEnd = nl === -1 ? text.length : nl;
  if (text.slice(start, lineEnd).trim()) return undefined; // something after the caret
  const line = text.slice(lineStart, start);
  const m = ITEM.exec(line);
  if (!m) return undefined;
  const [, indent = "", num, sep, bullet, space = " ", task, rest = ""] = m;
  if (!rest.trim()) return { removeFrom: lineStart };
  const marker = num !== undefined ? `${Number(num) + 1}${sep}` : bullet!;
  return { insert: `\n${indent}${marker}${space}${task ? "[ ] " : ""}` };
}
