import { SPEECH_PART_BYTES } from "@maalem/protocol";
import { describe, expect, test } from "vitest";
import { Downsampler, loudness, recordingParts } from "./pcm";

const run = (rate: number, input: Float32Array, block = 2048) => {
  const d = new Downsampler(rate);
  for (let i = 0; i < input.length; i += block) d.push(input.subarray(i, i + block));
  return d.all();
};
const tone = (rate: number, hz: number, seconds = 1) => Float32Array.from({ length: rate * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
/** How many times the sound goes up through zero in a second: its pitch. */
const pitch = (s: Int16Array) => s.reduce((n, v, i) => n + (i && s[i - 1]! < 0 && v >= 0 ? 1 : 0), 0);

describe("what a microphone gives, at the rate the daemon reads", () => {
  test.each([48_000, 44_100, 96_000, 16_000])("from %i a second: same length, same pitch, same volume", (rate) => {
    const out = run(rate, tone(rate, 200));
    expect(Math.abs(out.length - 16_000)).toBeLessThanOrEqual(1);
    expect(Math.abs(pitch(out) - 200)).toBeLessThanOrEqual(1);
    expect(Math.max(...out) / 32_767).toBeCloseTo(0.5, 1);
  });
  test("the size of the blocks changes nothing, and what is too loud is held", () => {
    const input = tone(44_100, 300, 0.2);
    expect(run(44_100, input, 128)).toEqual(run(44_100, input, 5000));
    expect([...run(16_000, Float32Array.from([2, -2]))]).toEqual([32_767, -32_767]);
  });
});
test("loudness: silence is nothing, a quiet voice already shows", () => {
  expect(loudness(new Float32Array(10))).toBe(0);
  expect(loudness(new Float32Array(10).fill(0.02))).toBeGreaterThan(0.15);
  expect(loudness(new Float32Array(10).fill(1))).toBe(1);
});
test("a recording is cut in parts that give it back", () => {
  const s = Int16Array.from({ length: SPEECH_PART_BYTES / 2 + 10 }, (_, i) => i % 1000);
  const parts = recordingParts(s);
  expect(parts).toHaveLength(2);
  const back = Uint8Array.from(Buffer.concat(parts.map((p) => Buffer.from(p, "base64"))));
  expect(new Int16Array(back.buffer)).toEqual(s);
});
