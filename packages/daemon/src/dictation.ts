import type { SpeechAccess } from "@maalem/ext-api";
import { SPEECH_MAX_SECONDS, SPEECH_RATE } from "@maalem/protocol";

/** One part of a recording, as a page sends it. */
export interface RecordingPart { id: string; part: number; parts: number; data: string }

/**
 * What people dictate: puts a page's recording together and has it written down by the extension that knows how. Nothing is stored, and
 * the text goes back to that page only: the person reads it before it is sent to anybody.
 */
export class Dictation {
  /** The recording each page is sending. A new one takes the place of one left unfinished; a page that goes away takes its own along. */
  private readonly sending = new WeakMap<object, { id: string; got: Buffer[] }>();

  /** How many each page has being written: one, and the one it started after giving that up. */
  private readonly writing = new WeakMap<object, number>();

  constructor(private readonly speech: () => SpeechAccess | undefined) {}

  /** The text once the last part is there, undefined before. */
  async receive(page: object, m: RecordingPart, words: readonly string[]): Promise<string | undefined> {
    const speech = this.speech();
    if (!speech) throw new Error("dictation is not available on this machine");
    const r = m.part === 0 ? { id: m.id, got: [] } : this.sending.get(page);
    if (!r || r.id !== m.id || r.got.length !== m.part || m.part >= m.parts) throw new Error("a part of the recording is missing");
    this.sending.set(page, r);
    r.got.push(Buffer.from(m.data, "base64"));
    if (r.got.reduce((n, b) => n + b.length, 0) > SPEECH_MAX_SECONDS * SPEECH_RATE * 2) {
      this.sending.delete(page);
      throw new Error("the recording is too long");
    }
    if (r.got.length < m.parts) return undefined;
    this.sending.delete(page);
    const busy = this.writing.get(page) ?? 0;
    if (busy >= 2) throw new Error("the recordings before this one are still being written down");
    const bytes = Uint8Array.from(Buffer.concat(r.got)); // its own memory, from its start: 16-bit samples need an even place
    this.writing.set(page, busy + 1);
    try {
      return await speech.write(new Int16Array(bytes.buffer, 0, bytes.length >> 1), SPEECH_RATE, words);
    } finally {
      this.writing.set(page, this.writing.get(page)! - 1);
    }
  }
}
