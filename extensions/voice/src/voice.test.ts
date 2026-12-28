import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SpeechState } from "@maalem/protocol";
import { engineInstalled } from "./daemon.js";
import { favoured, SpeechEngine } from "./engine.js";
import { SpeechModel, type ModelSource } from "./model.js";
import { Take } from "./take.js";

const root = mkdtempSync(path.join(tmpdir(), "maalem-voice-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the model's files", () => {
  const body = { "small.txt": Buffer.from("words\n"), "big.onnx": Buffer.alloc(300_000, 7) };
  const asked: string[] = [];
  let server: ReturnType<typeof Bun.serve>;
  let wrong = false;
  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        const name = new URL(req.url).pathname.slice(1) as keyof typeof body;
        const range = req.headers.get("range");
        asked.push(`${name} ${range ?? ""}`.trim());
        if (wrong) return new Response(Buffer.alloc(body[name].length, 1));
        const from = Number(range?.match(/\d+/)?.[0] ?? 0);
        return new Response(body[name].subarray(from), { status: range ? 206 : 200 });
      },
    });
  });
  afterAll(() => void server.stop(true));
  const source = (): ModelSource => ({ base: `http://127.0.0.1:${server.port}/`, files: Object.entries(body).map(([name, b]) => ({ name, bytes: b.length, sha256: createHash("sha256").update(b).digest("hex") })) });

  test("are fetched once, told as they come, and found again", async () => {
    const dir = path.join(root, "one"), said: SpeechState[] = [];
    const m = new SpeechModel(dir, source(), (s) => said.push(s));
    expect(m.state()).toEqual({ is: "missing", bytes: 300_006 });
    await Promise.all([m.install(), m.install()]);
    expect(asked).toEqual(["small.txt", "big.onnx"]);
    expect(said[0]).toEqual({ is: "downloading", bytes: 300_006, got: 0 });
    expect(said.at(-1)).toEqual({ is: "ready" });
    expect(readFileSync(path.join(dir, "big.onnx")).equals(body["big.onnx"])).toBe(true);
    expect(new SpeechModel(dir, source(), () => {}).state()).toEqual({ is: "ready" });
  });
  test("a download that was cut goes on from where it stopped", async () => {
    const dir = path.join(root, "cut");
    const m = new SpeechModel(dir, source(), () => {});
    await m.install();
    rmSync(path.join(dir, "big.onnx"));
    writeFileSync(path.join(dir, "big.onnx.part"), body["big.onnx"].subarray(0, 1000));
    asked.length = 0;
    const again = new SpeechModel(dir, source(), () => {});
    await again.install();
    expect(asked).toEqual(["big.onnx bytes=1000-"]);
    expect(again.state()).toEqual({ is: "ready" });
  });
  test("a file that is not the expected one is never taken, and can be asked for again", async () => {
    const dir = path.join(root, "wrong");
    const m = new SpeechModel(dir, source(), () => {});
    wrong = true;
    await m.install();
    expect(m.state()).toMatchObject({ is: "missing", error: "small.txt is not the expected file" });
    expect(existsSync(path.join(dir, "small.txt"))).toBe(false);
    wrong = false;
    await m.install();
    expect(m.state()).toEqual({ is: "ready" });
  });
});

describe("the process that writes", () => {
  const fake = path.join(root, "worker.ts");
  writeFileSync(fake, `process.on("message", (m) => {
    if (m.words.includes("crash")) process.exit(3);
    if (m.words.includes("stuck")) return;
    if (m.words.includes("slow")) Bun.sleepSync(300);
    process.send({ id: m.id, text: [process.pid, m.samples.length, m.rate, Object.keys(process.env).some((k) => k.startsWith("SECRET"))].join() });
  }); process.send({ ready: true });`);
  const make = (o = {}) => new SpeechEngine({ command: [process.execPath, fake], log: () => {}, ...o });
  const samples = Int16Array.from([1, 2, 3]);

  test("stays for the next one, without the daemon's environment", async () => {
    process.env.SECRET_TOKEN = "x";
    const e = make();
    const [a, b] = await Promise.all([e.write(samples, 16_000, []), e.write(samples, 16_000, [])]);
    delete process.env.SECRET_TOKEN;
    expect(a).toEndWith(",3,16000,false");
    expect(b).toBe(a);
    e.dispose();
  });
  test("a crash fails what was waiting, and the next one starts afresh", async () => {
    const e = make();
    await expect(e.write(samples, 16_000, ["crash"])).rejects.toThrow("stopped unexpectedly");
    expect(await e.write(samples, 16_000, [])).toContain(",3,");
    e.dispose();
  });
  test("one at a time: waiting for the others is not being late, and one that is stuck fails alone", async () => {
    const e = make({ patience: 700 });
    const all = await Promise.allSettled([["slow"], ["slow"], ["slow"], ["stuck"], ["slow"]].map((w) => e.write(samples, 16_000, w)));
    expect(all.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "rejected", "fulfilled"]);
    e.dispose();
  });
  test("one that is stuck is given up, one that idles goes away", async () => {
    const e = make({ patience: 400, idle: 50 });
    await expect(e.write(samples, 16_000, ["stuck"])).rejects.toThrow("too long");
    const first = await e.write(samples, 16_000, []);
    await new Promise((r) => setTimeout(r, 200));
    expect(await e.write(samples, 16_000, [])).not.toBe(first); // another process
    e.dispose();
  });
});

test("words to favour: the trade's and the workspace's, without what the engine cannot read", () => {
  const w = favoured(["manta-ovh", "nemo_next", "x", "a/../b", "73b4f08c", "nemo\nx"]);
  expect(w).toEqual(expect.arrayContaining(["pull request", "manta ovh", "nemo next"]));
  expect(w.some((x) => /[^\p{L}\d ]/u.test(x) || x === "x" || x === "73b4f08c")).toBe(false);
  expect(favoured(Array.from({ length: 200 }, (_, i) => `name ${i}`)).length).toBeLessThanOrEqual(60);
});

describe("what one person says in one go", () => {
  const rate = 100;
  /** Reads a recording as its length, and tells what it was given. */
  function make() {
    const read: number[] = [];
    return { read, take: new Take(rate, async (s) => (read.push(s.length), ` ${s.length} `)) };
  }
  test("is read again as it grows", async () => {
    const { take } = make();
    take.push(new Int16Array(50));
    expect(await take.text()).toBe("50");
    take.push(new Int16Array(70));
    expect(await take.text()).toBe("120");
  });
  test("a long one is cut where nothing is said, nothing is lost, and what is settled is not read again", async () => {
    const { take, read } = make(), all = new Int16Array(70 * rate).fill(9);
    all.fill(0, 24 * rate, 25 * rate);
    take.push(all);
    const lengths = (await take.text()).split(" ").map(Number);
    expect(lengths.reduce((a, b) => a + b)).toBe(all.length);
    expect(lengths[0]! / rate).toBeWithin(24, 25.01);
    expect(lengths.every((n) => n <= 30 * rate)).toBe(true);
    read.length = 0;
    take.push(new Int16Array(10));
    await take.text();
    expect(read).toEqual([lengths.at(-1)! + 10]);
  });
  test("next to no sound never reaches the engine, which would abort", async () => {
    const { take, read } = make();
    expect(await take.text()).toBe("");
    take.push(new Int16Array(9));
    expect([await take.text(), read]).toEqual(["", []]);
  });
});

test("the native library of this system loads", async () => {
  expect(engineInstalled()).toBe(true);
  const sherpa = (await import("sherpa-onnx-node")).default;
  expect(sherpa.version).toMatch(/^\d/);
});
