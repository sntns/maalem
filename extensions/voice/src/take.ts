import type { SpeechTake } from "@maalem/ext-api";

/** What the engine read: the words, and the moments between two sentences (`at` in samples, after `text.slice(0, chars)`). */
export interface Heard { text: string; ends: { chars: number; at: number }[] }

/** Without a sentence end for this long, it is cut all the same: each reading must stay quick. */
const LONGEST_SECONDS = 20;
/** Then at the quietest moment of its last seconds, between two words rather than inside one. */
const LOOK_BACK_SECONDS = 8;
/** The engine aborts, process and all, on next to no sound. */
const SHORTEST_SECONDS = 0.1;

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

  constructor(private readonly rate: number, private readonly read: (samples: Int16Array) => Promise<Heard>, private readonly corrected: (text: string) => string = (t) => t) {}

  push(samples: Int16Array): void {
    this.parts.push(samples);
  }

  async soFar(): Promise<string> {
    const now = words(await this.reading());
    const sure = alike(now, this.before);
    if (sure >= this.shown.length) this.shown = now.slice(0, sure);
    this.before = now;
    return this.joined(this.shown.join(" "));
  }
  async all(): Promise<string> {
    return this.joined(await this.reading());
  }
  private joined(last: string): string {
    return this.corrected([...this.settled, last].filter(Boolean).join(" "));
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
      if (rest.length < SHORTEST_SECONDS * this.rate) return "";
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
  private settle(text: string): void {
    if (text.trim()) this.settled.push(text.trim());
    this.before = this.shown = [];
  }
}
