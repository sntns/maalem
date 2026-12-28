import { describe, expect, test } from "bun:test";
import { SPEECH_MAX_SECONDS, SPEECH_RATE } from "@maalem/protocol";
import type { SpeechAccess } from "@maalem/ext-api";
import { Dictation } from "./dictation.js";

const b64 = (...v: number[]) => Buffer.from(Int16Array.from(v).buffer).toString("base64");
function make() {
  const wrote: { samples: number[]; rate: number; words: readonly string[] }[] = [];
  const speech: SpeechAccess = {
    state: () => ({ is: "ready" }), watch: () => {}, install: async () => {}, warm: () => {},
    write: async (samples, rate, words) => (wrote.push({ samples: [...samples], rate, words }), "hello"),
  };
  return { wrote, d: new Dictation(() => speech) };
}

describe("Dictation", () => {
  test("puts the parts together, whatever their size, and answers with the last one", async () => {
    const { d, wrote } = make();
    const page = {};
    expect(await d.receive(page, { id: "a", part: 0, parts: 2, data: b64(1, -2, 3) }, [])).toBeUndefined();
    expect(await d.receive(page, { id: "a", part: 1, parts: 2, data: b64(-32768) }, ["nemo"])).toBe("hello");
    expect(wrote).toEqual([{ samples: [1, -2, 3, -32768], rate: SPEECH_RATE, words: ["nemo"] }]);
  });
  test("two pages at once do not mix", async () => {
    const { d, wrote } = make();
    const [one, two] = [{}, {}];
    await d.receive(one, { id: "a", part: 0, parts: 2, data: b64(1) }, []);
    await d.receive(two, { id: "a", part: 0, parts: 2, data: b64(9) }, []);
    await d.receive(one, { id: "a", part: 1, parts: 2, data: b64(2) }, []);
    expect(wrote[0]!.samples).toEqual([1, 2]);
  });
  test("refuses a hole, a part of another recording, and what is too long; starting again works", async () => {
    const { d } = make();
    const page = {};
    await expect(d.receive(page, { id: "a", part: 1, parts: 2, data: "" }, [])).rejects.toThrow("missing");
    await d.receive(page, { id: "a", part: 0, parts: 3, data: b64(1) }, []);
    await expect(d.receive(page, { id: "a", part: 2, parts: 3, data: "" }, [])).rejects.toThrow("missing");
    await expect(d.receive(page, { id: "b", part: 1, parts: 3, data: "" }, [])).rejects.toThrow("missing");
    await expect(d.receive(page, { id: "c", part: 0, parts: 1, data: Buffer.alloc(SPEECH_MAX_SECONDS * SPEECH_RATE * 2 + 2).toString("base64") }, [])).rejects.toThrow("too long");
    expect(await d.receive(page, { id: "a", part: 0, parts: 1, data: b64(1) }, [])).toBe("hello");
  });
  test("a page has two being written at most, whatever it sends", async () => {
    let end = (_: string) => {};
    const slow = { write: () => new Promise<string>((r) => (end = r)) } as unknown as SpeechAccess;
    const d = new Dictation(() => slow), page = {};
    const one = { part: 0, parts: 1, data: b64(1) };
    void d.receive(page, { id: "a", ...one }, []);
    const second = d.receive(page, { id: "b", ...one }, []);
    await expect(d.receive(page, { id: "c", ...one }, [])).rejects.toThrow("still being written");
    end("done");
    expect(await second).toBe("done");
    void d.receive(page, { id: "d", ...one }, []);
  });
  test("says so when nothing here can write", async () => {
    await expect(new Dictation(() => undefined).receive({}, { id: "a", part: 0, parts: 1, data: "" }, [])).rejects.toThrow("not available");
  });
});
