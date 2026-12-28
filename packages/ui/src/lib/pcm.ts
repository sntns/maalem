import { SPEECH_RATE } from "@maalem/protocol";
import { toBase64 } from "./attachments";

/** Turns what a microphone gives (any rate, −1 to 1) into what the daemon reads: 16-bit samples, `SPEECH_RATE` a second. */
export class Downsampler {
  private readonly step: number;
  /** Where the next sample begins, in the samples still to come. */
  private at = 0;
  private sum = 0;
  private weight = 0;
  private readonly out: Int16Array[] = [];
  /** How many samples there are so far. */
  length = 0;

  constructor(rate: number) {
    this.step = rate / SPEECH_RATE;
  }

  /** Each sample is the mean of what it stands for: cheap, and high notes do not fold back into the voice. */
  push(block: Float32Array): void {
    const got: number[] = [];
    for (const v of block) {
      let left = 1;
      while (left > 0) {
        const part = Math.min(left, this.step - this.at);
        this.sum += v * part;
        this.weight += part;
        this.at += part;
        left -= part;
        if (this.step - this.at > 1e-9) continue;
        got.push(Math.round(Math.max(-1, Math.min(1, this.sum / this.weight)) * 32_767));
        this.at = this.sum = this.weight = 0;
        if (left < 1e-9) left = 0;
      }
    }
    this.out.push(Int16Array.from(got));
    this.length += got.length;
  }

  /** What came since sample `from`. */
  since(from: number): Int16Array {
    const got = new Int16Array(Math.max(0, this.length - from));
    let end = this.length;
    for (let i = this.out.length - 1; i >= 0 && end > from; i--) { // from the end: it is asked for again and again
      const b = this.out[i]!, start = end - b.length;
      got.set(b.subarray(Math.max(0, from - start)), Math.max(0, start - from));
      end = start;
    }
    return got;
  }
}

/** How loud a block is, 0 to 1 as an ear hears it: a quiet voice already moves it. */
export function loudness(block: Float32Array): number {
  let sum = 0;
  for (const v of block) sum += v * v;
  return Math.min(1, Math.sqrt(Math.sqrt(sum / Math.max(1, block.length))) * 1.4);
}

/** Samples as the socket carries them. */
export const samplesToBase64 = (s: Int16Array): string => toBase64(new Uint8Array(s.buffer, s.byteOffset, s.byteLength));
