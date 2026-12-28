import { SPEECH_PART_BYTES, type ClientMessage } from "@maalem/protocol";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ref } from "vue";
import { createRpc } from "@/lib/rpc";
import { createVoice } from "./voice";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

type Part = Extract<ClientMessage, { t: "voice_audio" }>;
const PART = SPEECH_PART_BYTES / 2;
function make(length = 0) {
  const sent: Part[] = [], said: string[] = [], rpc = createRpc(), on = ref(true), recording = { samples: length };
  const v = createVoice({ rpc, connected: () => on.value, send: (m) => void (m.t === "voice_audio" && sent.push(m)) });
  const w = v.writeDown({ length: () => recording.samples, since: (from) => new Int16Array(recording.samples - from) }, (t) => said.push(t));
  const answer = async (a: { text?: string; error?: string }) => (rpc.answer(sent.at(-1)!.id, a), await vi.advanceTimersByTimeAsync(0));
  const speak = async (n: number) => ((recording.samples += n), await vi.advanceTimersByTimeAsync(100));
  /** What was asked with each part, and how much sound it held. */
  const asked = () => sent.map((p) => [p.part, p.want, Buffer.from(p.data, "base64").length / 2]);
  return { w, sent, said, on, answer, speak, asked };
}

describe("a recording, sent while it is made", () => {
  test("asks for the text each time more was said, one part at a time, then for all of it", async () => {
    const m = make();
    await m.speak(5000);
    expect(m.sent).toHaveLength(0); // too little to be worth it
    await m.speak(7000);
    await m.speak(20_000); // the answer is not there yet
    expect(m.asked()).toEqual([[0, "soFar", 12_000]]);
    await m.answer({ text: "Hel" });
    await m.answer({ text: "Hello the" });
    const all = m.w.end();
    await vi.advanceTimersByTimeAsync(100);
    await m.answer({ text: "Hello there." });
    expect(await all).toEqual({ text: "Hello there." });
    expect(m.asked()).toEqual([[0, "soFar", 12_000], [1, "soFar", 20_000], [2, "all", 0]]);
    expect(m.said).toEqual(["Hel", "Hello the"]);
  });
  test("a slow line catches up before it asks for the text", async () => {
    const m = make(PART * 2 + 10);
    const all = m.w.end();
    await m.answer({});
    await m.answer({});
    await m.answer({ text: "Hello." });
    expect(await all).toEqual({ text: "Hello." });
    expect(m.asked()).toEqual([[0, undefined, PART], [1, undefined, PART], [2, "all", 10]]);
  });
  test("what fails while one speaks is sent again at the end, from the start", async () => {
    const m = make();
    await m.speak(12_000);
    m.on.value = false; // the connection is lost, then back
    await vi.advanceTimersByTimeAsync(0);
    m.on.value = true;
    await m.speak(12_000);
    expect(m.sent).toHaveLength(1);
    const all = m.w.end();
    expect(m.asked()[1]).toEqual([0, "all", 24_000]);
    expect(m.sent[1]!.id).not.toBe(m.sent[0]!.id);
    await m.answer({ text: "Hello." });
    expect(await all).toEqual({ text: "Hello." });
  });
  test("a failure at the end is told, and one that was given up sends nothing more", async () => {
    const m = make(12_000);
    const all = m.w.end();
    await m.answer({});
    await m.answer({ error: "no" });
    expect(await all).toEqual({ error: "no" });
    const n = make(PART * 3);
    n.w.drop();
    await n.answer({});
    await n.speak(50_000);
    expect(n.sent).toHaveLength(1);
  });
});
