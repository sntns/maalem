import type { SpeechAccess, SpeechTake } from "@maalem/ext-api";
import { SPEECH_MAX_SECONDS, SPEECH_RATE } from "@maalem/protocol";

/** One part of a recording, as a page sends it. */
export interface RecordingPart { id: string; part: number; data: string; want?: "soFar" | "all" }
interface Recording { id: string; parts: number; bytes: number; take: SpeechTake; reading: boolean }

/** A page stops by itself at the limit, give or take a moment. */
const MAX_BYTES = (SPEECH_MAX_SECONDS + 5) * SPEECH_RATE * 2;

/**
 * What people dictate: hands a page's recording, as it comes, to the extension that knows how to write it down. Nothing is stored, and
 * the text goes back to that page only: the person reads it before it is sent to anybody.
 */
export class Dictation {
  /** The recording each page is sending. A new one takes the place of one left unfinished; a page that goes away takes its own along. */
  private readonly sending = new WeakMap<object, Recording>();
  /** How many of each page are being read: one, and the one it started after giving that up. */
  private readonly reading = new WeakMap<object, number>();

  constructor(private readonly speech: () => SpeechAccess | undefined) {}

  /** The text, when the page asks for it with this part. */
  async receive(page: object, m: RecordingPart, words: readonly string[] = []): Promise<string | undefined> {
    const speech = this.speech();
    if (!speech) throw new Error("dictation is not available on this machine");
    const r = m.part === 0 ? { id: m.id, parts: 0, bytes: 0, take: speech.listen(SPEECH_RATE, words), reading: false } : this.sending.get(page);
    if (!r || r.id !== m.id || r.parts !== m.part || r.reading) throw new Error("a part of the recording is missing");
    this.sending.set(page, r);
    const drop = () => void (this.sending.get(page) === r && this.sending.delete(page));
    const bytes = Uint8Array.from(Buffer.from(m.data, "base64")); // its own memory, from its start: 16-bit samples need an even place
    r.parts++;
    r.bytes += bytes.length;
    if (r.bytes > MAX_BYTES) {
      drop();
      throw new Error("the recording is too long");
    }
    r.take.push(new Int16Array(bytes.buffer, 0, bytes.length >> 1));
    if (!m.want) return undefined;
    const busy = this.reading.get(page) ?? 0;
    if (busy >= 2) throw new Error("the recordings before this one are still being written down");
    this.reading.set(page, busy + 1);
    r.reading = true;
    try {
      const text = await (m.want === "all" ? r.take.all() : r.take.soFar());
      if (m.want === "all") drop();
      return text;
    } catch (e) {
      drop(); // the page starts again from the beginning
      throw e;
    } finally {
      r.reading = false;
      this.reading.set(page, this.reading.get(page)! - 1);
    }
  }
}
