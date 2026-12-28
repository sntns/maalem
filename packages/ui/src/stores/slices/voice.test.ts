import { SPEECH_PART_BYTES, type ClientMessage } from "@maalem/protocol";
import { describe, expect, test } from "vitest";
import { nextTick, ref } from "vue";
import { createRpc } from "@/lib/rpc";
import { createVoice } from "./voice";

type Part = Extract<ClientMessage, { t: "voice_audio" }>;
function make() {
  const sent: Part[] = [], rpc = createRpc(), on = ref(true);
  const v = createVoice({ rpc, connected: () => on.value, send: (m) => void (m.t === "voice_audio" && sent.push(m)) });
  const answer = async (a: { text?: string; error?: string }) => (rpc.answer(sent.at(-1)!.id, a), await new Promise((r) => setTimeout(r)));
  return { v, sent, on, answer };
}
const threeParts = new Int16Array(SPEECH_PART_BYTES + 10);

describe("sending a recording", () => {
  test("a part leaves once the one before has arrived, so the line keeps room for the rest", async () => {
    const { v, sent, answer } = make();
    const text = v.writeDown(threeParts, () => true);
    expect(sent.map((p) => [p.part, p.parts])).toEqual([[0, 3]]);
    await answer({});
    expect(sent).toHaveLength(2);
    await answer({});
    await answer({ text: "Hello." });
    expect(await text).toEqual({ text: "Hello." });
    expect(sent.map((p) => p.part)).toEqual([0, 1, 2]);
  });
  test("stops at once: given up, refused by the daemon, or the connection lost", async () => {
    const a = make();
    let wanted = true;
    const one = a.v.writeDown(threeParts, () => wanted);
    wanted = false;
    await a.answer({});
    await one;
    expect(a.sent).toHaveLength(1);
    const b = make();
    const two = b.v.writeDown(threeParts, () => true);
    await b.answer({ error: "no" });
    expect([await two, b.sent.length]).toEqual([{ error: "no" }, 1]);
    const c = make();
    const three = c.v.writeDown(threeParts, () => true);
    c.on.value = false;
    await nextTick();
    expect((await three).error).toBeTruthy();
    expect((await c.v.writeDown(threeParts, () => true)).error).toBeTruthy(); // nothing is sent into the void
    expect(c.sent).toHaveLength(1);
  });
});
