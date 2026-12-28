import { SPEECH_MAX_SECONDS, SPEECH_RATE } from "@maalem/protocol";
import { Downsampler, loudness } from "./pcm";

export interface Recording {
  /** How many samples there are so far (`SPEECH_RATE` a second). */
  length(): number;
  /** Those that came since the one numbered `from`. */
  since(from: number): Int16Array;
  /** Ends it: the microphone is let go, what was said stays. */
  stop(): void;
}

/** Hands each block to the page: the graph of a page that is busy would lose some otherwise. */
const TAP = `registerProcessor("maalem-tap", class extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(2048); this.at = 0; }
  process([input]) {
    const c = input[0];
    if (!c) return true;
    for (let i = 0; i < c.length; i++) {
      this.block[this.at++] = c[i];
      if (this.at === this.block.length) { this.port.postMessage(this.block.slice()); this.at = 0; }
    }
    return true;
  }
});`;

/** A page only gets a microphone at a secure address (https, or this very computer). */
export const canRecord = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== "undefined";

/** Starts to record; the browser asks the person first. `heard` gets how loud it is, `lost` is told when the microphone goes away. */
export async function record(heard: (level: number) => void, lost: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const release = () => stream.getTracks().forEach((t) => t.stop());
  const audio = new AudioContext();
  try {
    const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
    await audio.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    if (audio.state === "suspended") void audio.resume(); // not waited for: it may never answer, and the microphone must stay ours to let go
    const out = new Downsampler(audio.sampleRate);
    const tap = new AudioWorkletNode(audio, "maalem-tap", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (out.length < SPEECH_MAX_SECONDS * SPEECH_RATE) out.push(e.data);
      heard(loudness(e.data));
    };
    audio.createMediaStreamSource(stream).connect(tap);
    stream.getAudioTracks()[0]?.addEventListener("ended", lost);
    return {
      length: () => out.length,
      since: (from) => out.since(from),
      stop() {
        tap.port.onmessage = null;
        release();
        if (audio.state !== "closed") void audio.close();
      },
    };
  } catch (e) {
    release();
    void audio.close();
    throw e;
  }
}
