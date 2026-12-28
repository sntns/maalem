import type { SpeechTake } from "@maalem/ext-api";

/** What the engine read: the words, and the moments between two sentences (`at` in samples, after `text.slice(0, chars)`). */
export interface Heard { text: string; ends: { chars: number; at: number }[] }

/** Without a sentence end for this long, it is cut all the same: each reading must stay quick. */
const LONGEST_SECONDS = 20;
/** Then at the quietest moment of its last seconds, between two words rather than inside one. */
const LOOK_BACK_SECONDS = 8;
/** The engine aborts, process and all, on next to no sound. */
const SHORTEST_SECONDS = 0.1;

/**
 * What a silence settles, in seconds. A question soon: read again with what comes next, it easily becomes the start of a longer sentence and
 * loses its mark. A full stop later: the engine puts one after any words that end a reading, and one may only be looking for a word.
 */
export const PAUSE = { asked: 0.35, told: 1.2 };
/** Against the loudest moment: under this, nobody speaks. In a noisy room nothing is under it, and only what follows a sentence settles it. */
const QUIET = 0.1;

/** How loud each twentieth of a second is. */
function loudness(samples: Int16Array, rate: number): number[] {
  const frame = Math.round(rate / 20), out: number[] = [];
  for (let at = 0; at + frame <= samples.length; at += frame) {
    let sum = 0;
    for (let i = at; i < at + frame; i++) sum += samples[i]! * samples[i]!;
    out.push(Math.sqrt(sum / frame));
  }
  return out;
}
/** Only the noise of the room, which the engine may take for a word: quiet, and as loud from one moment to the next. After a cough, ordinary words are "quiet" too. */
function onlyNoise(loud: number[], loudest: number): boolean {
  const most = Math.max(...loud), usual = loud.toSorted((a, b) => a - b)[loud.length >> 2] ?? 0;
  return most < QUIET * loudest && most <= 2 * usual;
}
/** The silences that come after some words, in samples; the last one may go on. */
export function pauses(loud: number[], loudest: number, rate: number): { from: number; to: number }[] {
  const frame = Math.round(rate / 20), out: { from: number; to: number }[] = [];
  let from = -1, spoken = false;
  for (let i = 0; i <= loud.length; i++) {
    const quiet = i < loud.length && loud[i]! <= QUIET * loudest;
    if (quiet && from < 0) from = i;
    if (quiet) continue;
    if (spoken && from >= 0 && (i - from) * frame >= PAUSE.asked * rate) out.push({ from: from * frame, to: i * frame });
    spoken = true;
    from = -1;
  }
  return out;
}

/** Where to cut a recording with no sentence end that has become too long; undefined for one that is not. */
export function quietCut(samples: Int16Array, rate: number): number | undefined {
  const most = LONGEST_SECONDS * rate, frame = Math.round(rate / 10);
  if (samples.length <= most) return undefined;
  let cut = most, quietest = Infinity;
  for (let at = most - LOOK_BACK_SECONDS * rate; at + frame <= most; at += frame) {
    let loud = 0;
    for (let i = at; i < at + frame; i++) loud += samples[i]! * samples[i]!;
    if (loud <= quietest) {
      quietest = loud;
      cut = at + (frame >> 1);
    }
  }
  return cut;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** How many words two readings begin with alike. */
function alike(a: string[], b: string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && bare(a[n]!) === bare(b[n]!)) n++;
  return n;
}

/**
 * What one person says in one go, read again as it grows. A sentence that is over is settled: never read again, it does not change under
 * the eyes of the person and each reading stays quick. In the one being said, a word is shown once two readings in a row agree on it.
 */
export class Take implements SpeechTake {
  private settled: string[] = [];
  private parts: Int16Array[] = [];
  private before: string[] = [];
  private shown: string[] = [];
  /** Which of them a silence settled. */
  private readonly paused = new Set<number>();
  private loudest = 0;
  /** What was read up to a silence that did not settle it, and where that reading ended, by where the silence begins. */
  private readonly heads = new Map<number, { text: string; end: number }>();

  constructor(private readonly rate: number, private readonly read: (samples: Int16Array) => Promise<Heard>, private readonly corrected: (text: string) => string = (t) => t) {}

  push(samples: Int16Array): void {
    this.parts.push(samples);
  }

  async soFar(): Promise<string> {
    const now = words(await this.reading());
    const sure = alike(now, this.before);
    if (sure >= this.shown.length) this.shown = now.slice(0, sure);
    this.before = now;
    // the engine ends any reading with a full stop: it is shown once a silence or the next sentence says that this one is over
    return this.joined(this.shown.join(" ").replace(/\.$/, ""));
  }
  async all(): Promise<string> {
    return this.joined(await this.reading());
  }
  private joined(last: string): string {
    const said = [...this.settled, last].filter(Boolean);
    // the engine goes on in lower case: the silence was a hesitation, not the end of the sentence
    return this.corrected(said.map((s, i) => (this.paused.has(i) && /^\p{Ll}/u.test(said[i + 1] ?? "") ? s.replace(/[.?!]$/, "") : s)).join(" "));
  }

  /** Reads what is not settled yet, settles the sentences that are over, and gives the rest. */
  private async reading(): Promise<string> {
    let rest = new Int16Array(this.parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.parts) {
      rest.set(p, at);
      at += p.length;
    }
    for (;;) {
      this.parts = [rest];
      const loud = loudness(rest, this.rate);
      this.loudest = Math.max(this.loudest, ...loud);
      if (rest.length < SHORTEST_SECONDS * this.rate || onlyNoise(loud, this.loudest)) return "";
      const over = await this.overAtPause(rest, loud);
      if (over) {
        rest = rest.slice(over);
        continue;
      }
      const cut = quietCut(rest, this.rate);
      const heard = await this.read(cut === undefined ? rest : rest.slice(0, cut));
      // the last sentence but one: the start of the next one says that it is really over
      const end = heard.ends.at(-1);
      if (end) {
        this.settle(heard.text.slice(0, end.chars));
        rest = rest.slice(end.at);
        if (cut === undefined) {
          this.parts = [rest];
          return heard.text.slice(end.chars).trim();
        }
      } else if (cut === undefined) return heard.text.trim();
      else {
        this.settle(heard.text.trim().replace(/\.$/, "")); // in the middle of a sentence: its full stop is made up
        rest = rest.slice(cut);
      }
    }
  }
  /** A sentence that a silence ends is settled: where to go on from. */
  private async overAtPause(rest: Int16Array, loud: number[]): Promise<number | undefined> {
    for (const { from, to } of pauses(loud, this.loudest, this.rate)) {
      let head = this.heads.get(from);
      if (!head) {
        const end = (from + to) >> 1;
        if (from < SHORTEST_SECONDS * this.rate || end > LONGEST_SECONDS * this.rate) continue;
        head = { text: (await this.read(rest.slice(0, end))).text.trim(), end };
        this.heads.set(from, head);
      }
      if (!/[?!]$/.test(head.text) && !(head.text.endsWith(".") && to - from >= PAUSE.told * this.rate)) continue;
      this.paused.add(this.settled.length);
      this.settle(head.text);
      return head.end; // where it was read up to, even if the silence has grown: something may have been said softly since
    }
  }
  private settle(text: string): void {
    this.heads.clear();
    if (text.trim()) this.settled.push(text.trim());
    this.before = this.shown = [];
  }
}
