import { SPEECH_MAX_SECONDS } from "@maalem/protocol";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createDictation, dictationKey, spoken } from "./dictation";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);
function make(o: { samples?: number; answers?: { text?: string; error?: string }[]; refuse?: string } = {}) {
  const said: string[] = [], troubles: string[] = [], answers = o.answers ?? [{ text: " Hello. " }];
  let stopped = 0, dropped = 0, wrote = 0, grant: () => void = () => {}, lost = () => {};
  let hear: (level: number) => void = () => {}, tell: (text: string) => void = () => {};
  const d = createDictation({
    record: (heard, gone) => new Promise((resolve, reject) => {
      [hear, lost] = [heard, gone];
      if (o.refuse) return reject(Object.assign(new Error(), { name: o.refuse }));
      grant = () => resolve({ length: () => o.samples ?? 32_000, since: () => new Int16Array(0), stop: () => void stopped++ });
    }),
    write: (_recording, live) => (wrote++, (tell = live), { end: async () => answers.shift()!, drop: () => void dropped++ }),
    warm: () => {},
    trouble: (w) => troubles.push(w),
  });
  return { d, said, troubles, put: (x: string) => void said.push(x), grant: async () => (grant(), settle()), lost: () => lost(), hear: (l: number) => hear(l), tell: (x: string) => tell(x), counts: () => ({ stopped, dropped, wrote }) };
}

describe("dictating", () => {
  test("listens, writes, and puts the text where it was started", async () => {
    const m = make();
    void m.d.start(m.put);
    expect(m.d.phase.value).toBe("asking");
    await m.grant();
    expect(m.d.phase.value).toBe("listening");
    await vi.advanceTimersByTimeAsync(3100);
    expect(m.d.seconds.value).toBe(3);
    m.d.finish();
    expect(m.d.phase.value).toBe("writing");
    await settle();
    expect([m.said, m.d.phase.value, m.counts().stopped]).toEqual([["Hello."], "off", 1]);
  });
  test("finished by sending says so, once: never by itself, nor after a failure tried again", async () => {
    const m = make({ answers: [{ text: "a" }, { text: "b" }, { error: "no" }, { text: "c" }, { text: "d" }] });
    const got: [string, boolean][] = [];
    const speak = async (send?: boolean) => {
      void m.d.start((text, now) => void got.push([text, now]));
      await m.grant();
      m.d.finish(send);
      await settle();
    };
    await speak(true);
    await speak();
    await speak(true);
    expect(m.d.phase.value).toBe("failed");
    m.d.retry();
    await settle();
    void m.d.start((text, now) => void got.push([text, now]));
    await m.grant();
    m.lost(); // the microphone is unplugged
    await settle();
    expect(got).toEqual([["a", true], ["b", false], ["c", false], ["d", false]]);
  });
  test("cancelled at any moment, nothing is written and the microphone is let go", async () => {
    const m = make();
    void m.d.start(m.put);
    m.d.cancel(); // before the browser's answer
    await m.grant();
    expect([m.d.phase.value, m.counts()]).toEqual(["off", { stopped: 1, dropped: 0, wrote: 0 }]);
    void m.d.start(m.put);
    await m.grant();
    m.d.cancel();
    expect(m.counts()).toEqual({ stopped: 2, dropped: 1, wrote: 1 });
    void m.d.start(m.put);
    await m.grant();
    m.d.finish();
    m.d.cancel(); // while it is written down
    await settle();
    expect([m.said, m.counts().dropped, m.d.phase.value]).toEqual([[], 2, "off"]);
  });
  test("shows what is said as it comes, and nothing of it once it is over", async () => {
    const m = make();
    void m.d.start(m.put);
    await m.grant();
    m.tell("Hel");
    m.tell(" Hello the ");
    expect(m.d.live.value).toBe("Hello the");
    m.d.cancel();
    m.tell("Hello there"); // late
    expect([m.d.live.value, m.said]).toEqual(["", []]);
  });
  test("says when the microphone gives no sound at all, until it does", async () => {
    const m = make();
    void m.d.start(m.put);
    await m.grant();
    m.hear(0);
    await vi.advanceTimersByTimeAsync(1500);
    expect(m.d.mute.value).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(m.d.mute.value).toBe(true);
    m.hear(0.01);
    await vi.advanceTimersByTimeAsync(300);
    expect(m.d.mute.value).toBe(false);
  });
  test("a second one cannot start over the first", async () => {
    const m = make();
    void m.d.start(m.put);
    await m.grant();
    void m.d.start(() => m.said.push("other"));
    expect(m.d.phase.value).toBe("listening");
    m.d.finish();
    await settle();
    expect(m.said).toEqual(["Hello."]);
  });
  test("a failure keeps the recording, to try again", async () => {
    const m = make({ answers: [{ error: "offline" }, { text: "Again." }] });
    void m.d.start(m.put);
    await m.grant();
    m.d.finish();
    await settle();
    expect([m.d.phase.value, m.d.error.value]).toEqual(["failed", "offline"]);
    m.d.retry();
    await settle();
    expect([m.said, m.counts().wrote, m.d.phase.value]).toEqual([["Again."], 2, "off"]);
  });
  test("says what is wrong: no permission, no microphone, nothing said", async () => {
    for (const [refuse, why] of [["NotAllowedError", "refused"], ["NotFoundError", "noMicrophone"], ["NotReadableError", "microphone"]]) {
      const m = make({ refuse: refuse! });
      void m.d.start(m.put);
      await settle();
      expect([m.troubles, m.d.phase.value]).toEqual([[why], "off"]);
    }
    const short = make({ samples: 100 });
    void short.d.start(short.put);
    await short.grant();
    short.d.finish();
    expect([short.troubles, short.counts().dropped, short.d.phase.value]).toEqual([["nothing"], 1, "off"]);
    const silent = make({ answers: [{ text: "  " }] });
    void silent.d.start(silent.put);
    await silent.grant();
    silent.d.finish();
    await settle();
    expect([silent.troubles, silent.said]).toEqual([["nothing"], []]);
  });
  test("ends by itself: too long, the microphone unplugged, or let go before it was there", async () => {
    const m = make();
    void m.d.start(m.put);
    await m.grant();
    await vi.advanceTimersByTimeAsync((SPEECH_MAX_SECONDS + 1) * 1000);
    expect(m.said).toEqual(["Hello."]);
    const n = make();
    void n.d.start(n.put);
    await n.grant();
    n.lost();
    await settle();
    expect(n.said).toEqual(["Hello."]);
    const h = make();
    void h.d.start(h.put);
    h.d.finish();
    await h.grant();
    expect([h.d.phase.value, h.counts().stopped, h.said]).toEqual(["off", 1, []]);
  });
});

test("what was said is set apart from what is around it", () => {
  expect(spoken("", "Hello.", "")).toBe("Hello.");
  expect(spoken("First.", "Then.", "")).toBe(" Then.");
  expect(spoken("First.\n", "Then.", "end")).toBe("Then. ");
  expect(spoken("(", "so", ")")).toBe("so");
});

test("Enter and Escape are the dictation's only when they are meant for it", () => {
  const free = { here: true, covered: false, newLine: false };
  expect(dictationKey({ key: "Enter" }, "listening", free)).toBe("send");
  expect(dictationKey({ key: "Enter", shiftKey: true }, "listening", free)).toBe("keep"); // a new line there: it must not send
  expect(dictationKey({ key: "Enter" }, "listening", { ...free, newLine: true })).toBe("keep"); // a phone
  expect(dictationKey({ key: "Enter", metaKey: true }, "listening", { ...free, newLine: true })).toBe("send");
  expect(dictationKey({ key: "Escape" }, "listening", free)).toBe("cancel");
  expect(dictationKey({ key: "Escape" }, "writing", free)).toBe("cancel");
  expect(dictationKey({ key: "Enter" }, "writing", free)).toBeUndefined();
  expect(dictationKey({ key: "a" }, "listening", free)).toBeUndefined();
  expect(dictationKey({ key: "Escape" }, "failed", free)).toBeUndefined(); // the recording is kept: only its button drops it
  for (const key of ["Enter", "Escape"]) {
    expect(dictationKey({ key }, "off", free)).toBeUndefined();
    expect(dictationKey({ key }, "listening", { here: true, covered: true, newLine: false })).toBeUndefined();
    expect(dictationKey({ key }, "listening", { here: false, covered: false, newLine: false })).toBeUndefined();
  }
});
