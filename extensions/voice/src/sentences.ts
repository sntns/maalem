/**
 * The moments between two sentences, from what the engine tells of each token: its text and when it starts (seconds). Only a sentence
 * followed by at least `FOLLOWED` tokens counts: the full stop at the very end of a reading is a guess that the next words take away.
 */
const FOLLOWED = 3;
export function sentenceEnds(tokens: string[], starts: number[], rate: number): { chars: number; at: number }[] {
  const out: { chars: number; at: number }[] = [];
  let chars = -(tokens[0]?.length ?? 0) + (tokens[0]?.trimStart().length ?? 0); // the text starts without the first token's space
  tokens.forEach((t, i) => {
    chars += t.length;
    const next = tokens[i + 1];
    if (!/[.?!…]$/.test(t) || !next?.startsWith(" ") || i + FOLLOWED >= tokens.length) return;
    out.push({ chars, at: Math.round(((starts[i]! + starts[i + 1]!) / 2) * rate) });
  });
  return out;
}
