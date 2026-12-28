import { SPEECH_PART_BYTES, SPEECH_RATE, type ClientMessage, type SpeechState } from "@maalem/protocol";
import { ref, watch } from "vue";
import { t } from "@/i18n";
import type { WritingDown, Written } from "@/lib/dictation";
import { samplesToBase64 } from "@/lib/pcm";
import type { Recording } from "@/lib/recorder";
import type { createRpc } from "@/lib/rpc";

/** A part on a very slow line, and the end of the text: a slow machine takes its time, and one can cancel meanwhile. */
const PART_MS = 60_000;
const WRITING_MS = 10 * 60_000;
/** The text is asked for again once this much more was said. */
const FRESH = 0.5 * SPEECH_RATE;
const LOOK_MS = 100;

/** Dictation, the daemon's side of it: whether it can, and what it wrote. */
export function createVoice(d: { send: (m: ClientMessage) => void; rpc: ReturnType<typeof createRpc>; connected: () => boolean }) {
  const { send, rpc } = d;
  /** Undefined: this daemon has no dictation (an older one). */
  const speech = ref<SpeechState>();
  const warmSpeech = () => send({ t: "voice_warm" });
  const installSpeech = () => send({ t: "voice_install" });
  /** The part being sent. A lost connection takes it along: said at once, rather than after a long wait. */
  let waiting = "";
  watch(d.connected, (on) => void (!on && waiting && rpc.answer(waiting, { error: t("store.offline") })), { flush: "sync" });

  /** Sends a recording while it is made, and gives (`said`) the text so far each time there is more of it. */
  function writeDown(recording: Pick<Recording, "length" | "since">, said: (text: string) => void): WritingDown {
    let ended = false, dropped = false;
    let broke = false; // it failed while one spoke: the recording is whole, it is sent again at the end
    async function run(): Promise<Written> {
      const id = rpc.id("v");
      for (let at = 0, part = 0; !dropped; ) {
        if (!ended && recording.length() - at < FRESH) {
          await new Promise((r) => setTimeout(r, LOOK_MS));
          continue;
        }
        if (!d.connected()) return (broke = !ended), { error: t("store.offline") };
        const fresh = recording.since(at), now = fresh.subarray(0, SPEECH_PART_BYTES / 2);
        // late (a slow line, or a recording sent again): no text is asked for until it has caught up
        const want = now.length < fresh.length ? undefined : ended ? "all" : "soFar";
        waiting = id;
        const a = await rpc.expect<Written>(id, want === "all" ? WRITING_MS : PART_MS, { error: t("store.noAnswer") }, () => send({ t: "voice_audio", id, part, data: samplesToBase64(now), ...(want ? { want } : {}) }));
        if (waiting === id) waiting = "";
        if (a.error) broke = !ended;
        if (a.error || want === "all") return a;
        if (a.text !== undefined && !dropped) said(a.text);
        at += now.length;
        part++;
      }
      return {};
    }
    let going = run();
    return {
      end() {
        ended = true;
        if (broke) going = run();
        return going;
      },
      drop: () => void (dropped = true),
    };
  }
  return { speech, warmSpeech, installSpeech, writeDown };
}
