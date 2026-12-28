import type { ClientMessage, SpeechState } from "@maalem/protocol";
import { ref, watch } from "vue";
import { t } from "@/i18n";
import { recordingParts } from "@/lib/pcm";
import type { createRpc } from "@/lib/rpc";

/** A part on a very slow line, and the text: a slow machine takes its time, and one can cancel meanwhile. */
const PART_MS = 60_000;
const WRITING_MS = 10 * 60_000;

/** Dictation, the daemon's side of it: whether it can, and what it wrote. */
export function createVoice(d: { send: (m: ClientMessage) => void; rpc: ReturnType<typeof createRpc>; connected: () => boolean }) {
  const { send, rpc } = d;
  /** Undefined: this daemon has no dictation (an older one). */
  const speech = ref<SpeechState>();
  const warmSpeech = () => send({ t: "voice_warm" });
  const installSpeech = () => send({ t: "voice_install" });
  /** The recording being sent. A lost connection takes it along: said at once, rather than after a long wait. */
  let waiting = "";
  watch(d.connected, (on) => void (!on && waiting && rpc.answer(waiting, { error: t("store.offline") })), { flush: "sync" });
  /** `wanted` turns false when the person gave up: the rest is not sent. */
  async function writeDown(samples: Int16Array, wanted: () => boolean): Promise<{ text?: string; error?: string }> {
    const id = rpc.id("v");
    const parts = recordingParts(samples);
    for (const [part, data] of parts.entries()) {
      if (!wanted()) return {};
      if (!d.connected()) return { error: t("store.offline") }; // it would be lost: kept, to try again
      waiting = id;
      const last = part === parts.length - 1;
      const a = await rpc.expect<{ text?: string; error?: string }>(id, last ? WRITING_MS : PART_MS, { error: t("store.noAnswer") }, () => send({ t: "voice_audio", id, part, parts: parts.length, data }));
      if (waiting === id) waiting = "";
      if (last || a.error) return a;
    }
    return {};
  }
  return { speech, warmSpeech, installSpeech, writeDown };
}
