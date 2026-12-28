import { SPEECH_MAX_SECONDS, SPEECH_RATE } from "@maalem/protocol";
import { ref } from "vue";
import { enterAction, type KeyLike } from "./composerkeys";
import type { Recording } from "./recorder";

/**
 * Dictating a message: from the microphone to the text, one at a time for the page. It knows nothing of the composer: whoever starts it
 * says where the text goes (`put`), and it goes there even if the person looks at something else by then. `send`: the person finished by
 * asking for the message to go at once, rather than to read it first.
 *
 * `asking`: the browser asks for the microphone. `writing`: the daemon writes it down. `failed`: it could not, and the recording is kept.
 */
export type DictationPhase = "off" | "asking" | "listening" | "writing" | "failed";
export type DictationTrouble = "refused" | "noMicrophone" | "microphone" | "nothing";

/** What came of a recording: its text, or why there is none. */
export type Written = { text?: string; error?: string };
export interface WritingDown {
  /** The person has finished: all of it. */
  end(): Promise<Written>;
  /** Given up: nothing more is sent. */
  drop(): void;
}

/** Under this, nothing can have been said. */
const SHORTEST = 0.3 * SPEECH_RATE;
/** A microphone gives a little noise even in a silent room: one that gives nothing at all is off, or refused by the system. */
const MUTE_AFTER_SECONDS = 2;

export function createDictation(d: {
  record: (heard: (level: number) => void, lost: () => void) => Promise<Recording>;
  /** Has it written down, from the start of the recording: `said` gets the text so far while the person speaks. */
  write: (recording: Recording, said: (text: string) => void) => WritingDown;
  warm: () => void;
  trouble: (what: DictationTrouble) => void;
  now?: () => number;
}) {
  const now = d.now ?? Date.now;
  const phase = ref<DictationPhase>("off");
  const level = ref(0);
  const seconds = ref(0);
  /** What was said so far. Its last words may still change. */
  const live = ref("");
  /** The microphone gives no sound at all. */
  const mute = ref(false);
  const error = ref("");
  let turn = 0; // what came of an earlier one is dropped
  let recording: Recording | undefined;
  let writing: WritingDown | undefined;
  let put: (text: string, send: boolean) => void = () => {};
  let sends = false;
  let clock: ReturnType<typeof setInterval> | undefined;
  /** Finished before the microphone was there (a button held for an instant). */
  let hasty = false;

  function rest() {
    clearInterval(clock);
    recording = writing = undefined;
    level.value = seconds.value = 0;
    live.value = error.value = "";
    mute.value = false;
    phase.value = "off";
  }
  const follow = (mine: number) => (writing = d.write(recording!, (text) => { if (mine === turn) live.value = text.trim(); }));

  async function start(where: (text: string, send: boolean) => void) {
    if (phase.value !== "off" && phase.value !== "failed") return;
    rest();
    const mine = ++turn;
    put = where;
    hasty = sends = false;
    phase.value = "asking";
    let got: Recording, sound = false;
    try {
      got = await d.record((l) => {
        if (mine !== turn) return;
        level.value = l;
        if (l > 0) sound = true;
      }, () => { if (mine === turn) finish(); });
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
    d.warm(); // not before: loading the model keeps the machine busy, and the first words would be missed
    follow(mine);
    clock = setInterval(() => {
      seconds.value = Math.floor((now() - from) / 1000);
      mute.value = !sound && seconds.value >= MUTE_AFTER_SECONDS;
      if (seconds.value >= SPEECH_MAX_SECONDS) finish();
    }, 250);
  }

  function finish(send = false) {
    if (phase.value === "asking") return void (hasty = true);
    if (phase.value !== "listening" || !recording) return;
    clearInterval(clock);
    sends = send;
    recording.stop();
    if (recording.length() < SHORTEST) {
      cancel();
      return d.trouble("nothing");
    }
    void end();
  }

  async function end() {
    const mine = turn;
    phase.value = "writing";
    const a = await writing!.end();
    if (mine !== turn) return;
    if (a.text === undefined) {
      sends = false; // tried again later: the person reads it first
      error.value = a.error ?? "";
      phase.value = "failed";
      return;
    }
    const text = a.text.trim();
    rest();
    if (text) put(text, sends);
    else d.trouble("nothing");
  }
  /** The recording is kept after a failure: it is sent again, from its start. */
  function retry() {
    if (phase.value !== "failed") return;
    follow(turn);
    void end();
  }

  function cancel() {
    turn++;
    writing?.drop();
    recording?.stop();
    rest();
  }

  return { phase, level, seconds, live, mute, error, start, finish, cancel, retry };
}

/**
 * What a key does while one dictates. Only Enter and Escape, and only when they are meant for it: `here` = the focus is on the composer, its
 * microphone or nothing at all; `covered` = a menu, a dialog or a picture is on top. An Enter that would be a new line in the composer (with
 * Shift, on a phone: `newLine`) only ends the dictation: it must not send what it never sends. A recording kept after a failure is never dropped
 * by a key: it has its own buttons.
 */
export function dictationKey(e: KeyLike, phase: DictationPhase, o: { here: boolean; covered: boolean; newLine: boolean }): "send" | "keep" | "cancel" | undefined {
  if (!o.here || o.covered || phase === "off" || phase === "failed") return undefined;
  if (e.key === "Escape") return "cancel";
  if (e.key !== "Enter" || phase === "writing") return undefined;
  return enterAction(e, o.newLine) === "send" ? "send" : "keep";
}

/** What was said, set apart from what is written around it. */
export function spoken(before: string, text: string, after: string): string {
  return `${before && !/[\s([{«"'`/@-]$/.test(before) ? " " : ""}${text}${/^[\p{L}\d]/u.test(after) ? " " : ""}`;
}
