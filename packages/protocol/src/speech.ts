/** Dictation: what a page records and what the daemon needs to write it down (`voice_*` messages). */

/** What a page sends: one channel of 16-bit little-endian samples, this many a second. */
export const SPEECH_RATE = 16_000;
/** The longest a person may speak in one go. */
export const SPEECH_MAX_SECONDS = 300;
/**
 * A recording travels in parts of at most this many bytes, each sent once the one before has arrived: a slow line still has room for the
 * rest, and the page's `ping` is answered in time (a socket that stays silent is dropped).
 */
export const SPEECH_PART_BYTES = 96 * 1024;
export const SPEECH_MAX_PARTS = Math.ceil((SPEECH_MAX_SECONDS * SPEECH_RATE * 2) / SPEECH_PART_BYTES);

/** Whether this daemon can write down what is said. Its model is fetched once, when an admin asks for it. */
export type SpeechState =
  | { is: "unsupported" }
  /** `error`: why the last try failed. */
  | { is: "missing"; bytes: number; error?: string }
  | { is: "downloading"; bytes: number; got: number }
  | { is: "ready" };
