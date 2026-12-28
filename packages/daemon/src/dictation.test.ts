import { describe, expect, test } from "bun:test";
import { SPEECH_MAX_SECONDS, SPEECH_RATE } from "@maalem/protocol";
import type { SpeechAccess } from "@maalem/ext-api";
import { Dictation } from "./dictation.js";

const b64 = (...v: number[]) => Buffer.from(Int16Array.from(v).buffer).toString("base64");
/** Writes down the samples themselves. */
function make(text = async (all: number[]) => all.join(" ")) {
  const heard: { rate: number; words: readonly string[] }[] = [];
  const speech: SpeechAccess = {
    state: () => ({ is: "ready" }), watch: () => {}, install: async () => {}, warm: () => {},
    listen: (rate, words) => {
      const all: number[] = [];
      heard.push({ rate, words });
      return { push: (s) => void all.push(...s), text: () => text(all) };
    },
  };
  return { heard, d: new Dictation(() => speech) };
}

describe("Dictation", () => {
  test("gives the text as the recording comes, then the whole of it", async () => {
    const { d, heard } = make(), page = {};
    expect(await d.receive(page, { id: "a", part: 0, data: b64(1, -2), want: "soFar" }, ["nemo"])).toBe("1 -2");
    expect(await d.receive(page, { id: "a", part: 1, data: b64(3) }, [])).toBeUndefined();
    expect(await d.receive(page, { id: "a", part: 2, data: b64(-32768), want: "all" }, [])).toBe("1 -2 3 -32768");
    expect(heard).toEqual([{ rate: SPEECH_RATE, words: ["nemo"] }]);
    await expect(d.receive(page, { id: "a", part: 3, data: "" }, [])).rejects.toThrow("missing"); // it is over
  });
  test("two pages at once do not mix", async () => {
    const { d } = make(), [one, two] = [{}, {}];
    await d.receive(one, { id: "a", part: 0, data: b64(1) }, []);
    await d.receive(two, { id: "a", part: 0, data: b64(9) }, []);
    expect(await d.receive(one, { id: "a", part: 1, data: b64(2), want: "all" }, [])).toBe("1 2");
  });
  test("refuses a hole, a part of another recording, and what is too long; starting again works", async () => {
    const { d } = make(), page = {};
    await expect(d.receive(page, { id: "a", part: 1, data: "" }, [])).rejects.toThrow("missing");
    await d.receive(page, { id: "a", part: 0, data: b64(1) }, []);
    await expect(d.receive(page, { id: "a", part: 2, data: "" }, [])).rejects.toThrow("missing");
    await expect(d.receive(page, { id: "b", part: 1, data: "" }, [])).rejects.toThrow("missing");
    await expect(d.receive(page, { id: "c", part: 0, data: Buffer.alloc((SPEECH_MAX_SECONDS + 6) * SPEECH_RATE * 2).toString("base64") }, [])).rejects.toThrow("too long");
    expect(await d.receive(page, { id: "a", part: 0, data: b64(1), want: "all" }, [])).toBe("1");
  });
  test("one part at a time, and two recordings of a page at most, whatever it sends", async () => {
    const ends: ((t: string) => void)[] = [];
    const { d } = make(() => new Promise((r) => ends.push(r))), page = {};
    const first = d.receive(page, { id: "a", part: 0, data: b64(1), want: "soFar" }, []);
    await expect(d.receive(page, { id: "a", part: 1, data: b64(1) }, [])).rejects.toThrow("missing");
    const second = d.receive(page, { id: "b", part: 0, data: b64(1), want: "all" }, []);
    await expect(d.receive(page, { id: "c", part: 0, data: b64(1), want: "all" }, [])).rejects.toThrow("still being written");
    ends[0]!("old");
    ends[1]!("done");
    expect([await first, await second]).toEqual(["old", "done"]);
  });
  test("says so when nothing here can write", async () => {
    await expect(new Dictation(() => undefined).receive({}, { id: "a", part: 0, data: "" }, [])).rejects.toThrow("not available");
  });
});
