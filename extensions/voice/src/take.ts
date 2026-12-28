import type { SpeechTake } from "@maalem/ext-api";

/** Past this, what was said is written for good and only the rest is read again: each reading stays quick, whatever the length. */
const READ_AGAIN_SECONDS = 30;
/** It is cut at the quietest moment of its last seconds, between two words rather than inside one. */
const LOOK_BACK_SECONDS = 10;
/** The engine aborts, process and all, on next to no sound. */
const SHORTEST_SECONDS = 0.1;

/** Where to cut a recording that is too long to read in one go; undefined for one that is not. */
export function quietCut(samples: Int16Array, rate: number): number | undefined {
  const most = READ_AGAIN_SECONDS * rate, frame = Math.round(rate / 10);
  if (samples.length <= most) return undefined;
  let cut = most, quietest = Infinity;
  for (let at = most - LOOK_BACK_SECONDS * rate; at + frame <= most; at += frame) {
    let loud = 0;
    for (let i = at; i < at + frame; i++) loud += samples[i]! * samples[i]!;
    if (loud <= quietest) { // the latest of equals: longer pieces read better
      quietest = loud;
      cut = at + (frame >> 1);
    }
  }
  return cut;
}

/** What one person says in one go, read again as it grows: the last words settle once the next ones are there. */
export class Take implements SpeechTake {
  private readonly settled: string[] = [];
  private parts: Int16Array[] = [];

  constructor(private readonly rate: number, private readonly read: (samples: Int16Array) => Promise<string>) {}

  push(samples: Int16Array): void {
    this.parts.push(samples);
  }

  async text(): Promise<string> {
    let rest = new Int16Array(this.parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.parts) {
      rest.set(p, at);
      at += p.length;
    }
    for (let cut = quietCut(rest, this.rate); cut !== undefined; cut = quietCut(rest, this.rate)) {
      this.settled.push(await this.read(rest.slice(0, cut)));
      rest = rest.slice(cut);
    }
    this.parts = [rest];
    const last = rest.length < SHORTEST_SECONDS * this.rate ? "" : await this.read(rest);
    return [...this.settled, last].map((s) => s.trim()).filter(Boolean).join(" ");
  }
}
