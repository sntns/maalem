import { SPEECH_MAX_SECONDS, SPEECH_RATE } from "@maalem/protocol";
import { ref } from "vue";
import type { Recording } from "./recorder";

/**
 * Dictating a message: from the microphone to the text, one at a time for the page. It knows nothing of the composer: whoever starts it
 * says where the text goes (`put`), and it goes there even if the person looks at something else by then. Nothing is sent to the agent.
 *
 * `asking`: the browser asks for the microphone. `writing`: the daemon writes it down. `failed`: it could not, and the recording is kept.
 */
export type DictationPhase = "off" | "asking" | "listening" | "writing" | "failed";
export type DictationTrouble = "refused" | "noMicrophone" | "microphone" | "nothing";

/** Under this, nothing can have been said. */
const SHORTEST = 0.3 * SPEECH_RATE;

export function createDictation(d: {
  record: (heard: (level: number) => void, lost: () => void) => Promise<Recording>;
  /** Has it written down; `error` says why it was not. `wanted` turns false once it was given up. */
  write: (samples: Int16Array, wanted: () => boolean) => Promise<{ text?: string; error?: string }>;
  warm: () => void;
  trouble: (what: DictationTrouble) => void;
  now?: () => number;
}) {
  const now = d.now ?? Date.now;
  const phase = ref<DictationPhase>("off");
  const level = ref(0);
  const seconds = ref(0);
  const error = ref("");
  let turn = 0; // what came of an earlier one is dropped
  let recording: Recording | undefined;
  let kept: Int16Array | undefined;
  let put: (text: string) => void = () => {};
  let clock: ReturnType<typeof setInterval> | undefined;
  /** Finished before the microphone was there (a button held for an instant). */
  let hasty = false;

  function rest() {
    clearInterval(clock);
    recording = kept = undefined;
    level.value = seconds.value = 0;
    error.value = "";
    phase.value = "off";
  }

  async function start(where: (text: string) => void) {
    if (phase.value !== "off" && phase.value !== "failed") return;
    rest();
    const mine = ++turn;
    put = where;
    hasty = false;
    phase.value = "asking";
    d.warm();
    let got: Recording;
    try {
      got = await d.record((l) => { if (mine === turn) level.value = l; }, () => { if (mine === turn) finish(); });
    } catch (e) {
      if (mine !== turn) return;
      rest();
      const name = (e as { name?: string })?.name;
      return d.trouble(name === "NotAllowedError" ? "refused" : name === "NotFoundError" ? "noMicrophone" : "microphone");
    }
    if (mine !== turn) return void got.stop(); // cancelled meanwhile
    recording = got;
    if (hasty) return cancel();
    const from = now();
    phase.value = "listening";
    clock = setInterval(() => {
      seconds.value = Math.floor((now() - from) / 1000);
      if (seconds.value >= SPEECH_MAX_SECONDS) finish();
    }, 250);
  }

  function finish() {
    if (phase.value === "asking") return void (hasty = true);
    if (phase.value !== "listening" || !recording) return;
    clearInterval(clock);
    kept = recording.stop().subarray(0, SPEECH_MAX_SECONDS * SPEECH_RATE);
    recording = undefined;
    if (kept.length < SHORTEST) {
      rest();
      return d.trouble("nothing");
    }
    void send();
  }

  async function send() {
    if (!kept) return;
    const mine = ++turn;
    phase.value = "writing";
    const a = await d.write(kept, () => mine === turn);
    if (mine !== turn) return;
    if (a.text === undefined) {
      error.value = a.error ?? "";
      phase.value = "failed";
      return;
    }
    const text = a.text.trim();
    rest();
    if (text) put(text);
    else d.trouble("nothing");
  }

  function cancel() {
    turn++;
    recording?.stop();
    rest();
  }

  return { phase, level, seconds, error, start, finish, cancel, retry: () => void (phase.value === "failed" && send()) };
}

/**
 * What a key does while one dictates. Only Enter and Escape, and only when they are meant for it: `here` = the focus is on the composer, its
 * microphone or nothing at all; `covered` = a menu, a dialog or a picture is on top. A recording kept after a failure is never dropped
 * by a key: it has its own buttons.
 */
export function dictationKey(key: string, phase: DictationPhase, o: { here: boolean; covered: boolean }): "finish" | "cancel" | undefined {
  if (!o.here || o.covered || phase === "off" || phase === "failed") return undefined;
  if (key === "Escape") return "cancel";
  return key === "Enter" && phase !== "writing" ? "finish" : undefined;
}

/** What was said, set apart from what is written around it. */
export function spoken(before: string, text: string, after: string): string {
  return `${before && !/[\s([{«"'`/@-]$/.test(before) ? " " : ""}${text}${/^[\p{L}\d]/u.test(after) ? " " : ""}`;
}
