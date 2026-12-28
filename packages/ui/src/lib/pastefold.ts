/**
 * A large paste (a log, a stack trace, a file) would fill the composer: it stays in the field as one short token, e.g.
 * `[Texte collé n°1 : 120 lignes]`, and the full text is kept beside it. When the message goes, each token still in the text is replaced
 * by what was pasted. The token is ordinary text: undo, cut and the draft's storage treat it like any other, and a token the person
 * edits by hand no longer matches, so it is sent as written (its paste is dropped). The exact token is stored with its text, so a change
 * of language does not break an old draft.
 */

export interface Paste {
  id: number;
  token: string;
  text: string;
}

export const PASTE_MAX_LINES = 30;
export const PASTE_MAX_CHARS = 3000;

export const lineCount = (text: string) => text.split("\n").length;
/** A paste this large is folded into a token. */
export const isLargePaste = (text: string) => lineCount(text) > PASTE_MAX_LINES || text.length > PASTE_MAX_CHARS;

/** Line ends as a textarea keeps them, so what is sent is what was seen. */
export const normalizePaste = (text: string) => text.replace(/\r\n?/g, "\n");

/** The next paste's number in this draft. */
export const nextPasteId = (pastes: readonly Paste[]) => pastes.reduce((n, p) => Math.max(n, p.id), 0) + 1;

/** The pastes whose token is still in the text (the others were removed or edited by hand). */
export const livePastes = (text: string, pastes: readonly Paste[]) => pastes.filter((p) => text.includes(p.token));

/** The text to send: each token replaced, once, by its paste. */
export function expandPastes(text: string, pastes: readonly Paste[]): string {
  let out = text;
  for (const p of pastes) {
    const at = out.indexOf(p.token);
    if (at !== -1) out = out.slice(0, at) + p.text + out.slice(at + p.token.length);
  }
  return out;
}
