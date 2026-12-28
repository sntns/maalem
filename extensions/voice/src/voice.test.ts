import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SpeechState } from "@maalem/protocol";
import { engineInstalled } from "./daemon.js";
import { SpeechEngine } from "./engine.js";
import { SpeechModel, type ModelSource } from "./model.js";
import { sentenceEnds } from "./sentences.js";
import { Take, type Heard } from "./take.js";
import { corrected, favoured } from "./trade.js";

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
  writeFileSync(fake, `const CRASH = 1, STUCK = 2, SLOW = 4; process.on("message", (m) => {
    if (m.samples.length === CRASH) process.exit(3);
    if (m.samples.length === STUCK) return;
    if (m.samples.length === SLOW) Bun.sleepSync(300);
    process.send({ id: m.id, ends: [], text: [process.pid, m.samples.length, m.rate, Object.keys(process.env).some((k) => k.startsWith("SECRET"))].join() });
  }); process.send({ ready: true });`);
  const make = (o = {}) => new SpeechEngine({ command: [process.execPath, fake], log: () => {}, ...o });
  const samples = Int16Array.from([1, 2, 3]), sized = (n: number) => new Int16Array(n);
  const [CRASH, STUCK, SLOW] = [sized(1), sized(2), sized(4)];

  test("stays for the next one, without the daemon's environment", async () => {
    process.env.SECRET_TOKEN = "x";
    const e = make();
    const [a, b] = await Promise.all([e.write(samples, 16_000), e.write(samples, 16_000)]);
    delete process.env.SECRET_TOKEN;
    expect(a.text).toEndWith(",3,16000,false");
    expect(b).toEqual(a);
    e.dispose();
  });
  test("a crash fails what was waiting, and the next one starts afresh", async () => {
    const e = make();
    await expect(e.write(CRASH, 16_000)).rejects.toThrow("stopped unexpectedly");
    expect((await e.write(samples, 16_000)).text).toContain(",3,");
    e.dispose();
  });
  test("one at a time: waiting for the others is not being late, and one that is stuck fails alone", async () => {
    const e = make({ patience: 700 });
    const all = await Promise.allSettled([SLOW, SLOW, SLOW, STUCK, SLOW].map((x) => e.write(x, 16_000)));
    expect(all.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "rejected", "fulfilled"]);
    e.dispose();
  });
  test("one that is stuck is given up, one that idles goes away", async () => {
    const e = make({ patience: 400, idle: 50 });
    await expect(e.write(STUCK, 16_000)).rejects.toThrow("too long");
    const first = await e.write(samples, 16_000);
    await new Promise((r) => setTimeout(r, 200));
    expect(await e.write(samples, 16_000)).not.toEqual(first); // another process
    e.dispose();
  });
});

describe("what one person says in one go", () => {
  const rate = 100;
  /** An engine that reads what it is told to, whatever the sound, and tells how much of it there was. */
  function make(...answers: (string | Heard)[]) {
    const read: number[] = [];
    const take = new Take(rate, async (s) => {
      read.push(s.length);
      const a = answers.shift() ?? "";
      return typeof a === "string" ? { text: a, ends: [] } : a;
    });
    const say = async (n = rate) => (take.push(new Int16Array(n)), take.soFar());
    return { take, read, say };
  }
  test("a word shows once two readings agree on it, and what shows does not come and go", async () => {
    const { say } = make("Hello", "Hello there", "Hello their old", "Hello there old friend", "Hello there old friends of", "Hello there old friends of mine");
    expect([await say(), await say(), await say(), await say(), await say(), await say()]).toEqual(["", "Hello", "Hello", "Hello", "Hello there old", "Hello there old friends of"]);
  });
  test("a sentence that is over is settled: it is not read again, whatever comes next", async () => {
    const { say, take, read } = make({ text: "First one. And then", ends: [{ chars: 10, at: 60 }] }, "And then more", "And then more.");
    expect(await say(100)).toBe("First one.");
    expect(await say(100)).toBe("First one. And then");
    expect(await take.all()).toBe("First one. And then more.");
    expect(read).toEqual([100, 140, 140]);
  });
  test("no sentence end for long: cut where nothing is said, its made-up full stop dropped, nothing lost", async () => {
    const { take, read } = make("one.", "two.", "three.");
    const all = new Int16Array(45 * rate).fill(9);
    all.fill(0, 14.6 * rate, 14.9 * rate);
    take.push(all);
    expect(await take.all()).toBe("one two three.");
    expect(read.reduce((a, b) => a + b)).toBe(all.length);
    expect(read[0]! / rate).toBeWithin(14.5, 15.01);
    expect(read.every((n) => n <= 20 * rate)).toBe(true);
  });
  test("a silence settles a question at once, a full stop only when it lasts", async () => {
    // reads what is said (one word per second of sound): the mark at its end goes as soon as something follows, as with the real engine
    const said = (...bits: (string | number)[]) => {
      const sound: number[] = [], words: [number, string][] = [];
      for (const b of bits) {
        if (typeof b === "string") words.push([sound.length + rate, b]);
        sound.push(...Array.from({ length: typeof b === "string" ? rate : b * rate }, () => (typeof b === "string" ? 900 + words.length : 0)));
      }
      const take = new Take(rate, async (s) => {
        const heard = words.filter((_, i) => s.lastIndexOf(901 + i) - s.indexOf(901 + i) > 0.9 * rate && s.includes(901 + i)).map(([, w]) => w);
        return { text: heard.map((w, i) => (i < heard.length - 1 ? w.replace(/[?.]$/, "") : w)).join(" "), ends: [] };
      });
      return { take, sound: new Int16Array(sound) };
    };
    const all = async (...bits: (string | number)[]) => {
      const { take, sound } = said(...bits);
      for (let at = 0; at < sound.length; at += rate / 2) (take.push(sound.slice(at, at + rate / 2)), await take.soFar());
      return take.all();
    };
    expect(await all("Ready?", 0.4, "It", "works.")).toBe("Ready? It works.");
    expect(await all("Ready?", 0.9, "for", "it?")).toBe("Ready for it?"); // goes on in lower case: a hesitation
    expect(await all("ready?", 0.2, "it", "works.")).toBe("ready it works."); // no silence: the engine decides
    expect(await all("we", "could.", 0.8, "wait.")).toBe("we could wait."); // looking for a word
    expect(await all("Done.", 1.5, "Next", "one.")).toBe("Done. Next one.");
    const { take, sound } = said("Done.", 2);
    const seen: string[] = [];
    for (let at = 0; at < sound.length; at += rate / 2) (take.push(sound.slice(at, at + rate / 2)), seen.push(await take.soFar()));
    expect(seen).toEqual(["", "", "Done", "Done", "Done.", "Done."]); // its full stop shows once it is over
    expect(await all("done?", 3)).toBe("done?"); // the silence left at the end is not read
  });
  test("what is said far more softly than the loudest moment is not lost", async () => {
    // one word per second of sound, each at a level of its own, coming and going as a voice does; read when at least half of it is there
    const levels: [number, string][] = [[9000, "Hello."], [0, ""], [0, ""], [401, "one"], [402, "two"], [9001, "three"], [0, ""], [403, "four"], [404, "five."]];
    const sound = new Int16Array(levels.flatMap(([l]) => Array.from({ length: rate }, (_, i) => (i % 20 < 10 ? l : 0))));
    for (const step of [rate / 4, rate / 2, rate, sound.length]) {
      const take = new Take(rate, async (s) => ({ text: levels.filter(([l, w]) => w && s.filter((x) => x === l).length > rate / 4).map(([, w]) => w).join(" "), ends: [] }));
      for (let at = 0; at < sound.length; at += step) (take.push(sound.slice(at, at + step)), await take.soFar());
      expect((await take.all()).toLowerCase()).toBe("hello one two three four five.");
    }
  });
  test("the noise of the room after the last sentence is not read: the engine may take it for a word", async () => {
    const take = new Take(rate, async (s) => ({ text: s.includes(9000) ? "Hello." : "Yeah.", ends: [] }));
    take.push(new Int16Array(rate).fill(9000));
    for (let i = 0; i < 6; i++) (take.push(new Int16Array(rate / 2).map((_, k) => 300 + (k % 3) * 20)), await take.soFar());
    expect(await take.all()).toBe("Hello.");
  });
  test("next to no sound never reaches the engine, which would abort", async () => {
    const { take, read, say } = make("never");
    expect([await take.all(), await say(9), read]).toEqual(["", "", []]);
  });
});
test("a sentence is over when the next one has begun; it is cut between the two", () => {
  const read = (tokens: string[]) => sentenceEnds(tokens, tokens.map((_, i) => i), 10);
  expect(read([" Hel", "lo", ".", " And", " then", " more"])).toEqual([{ chars: 6, at: 25 }]);
  expect(read([" Hel", "lo", ".", " And"])).toEqual([]); // may still change
  expect(read([" It", " is", " 3", ".", "5", " or", " so"])).toEqual([]); // not the end of a sentence
  expect(read([])).toEqual([]);
});

describe("the trade's words", () => {
  test("favoured with the workspace's names, without what the engine cannot read", () => {
    const w = favoured(["manta-ovh", "nemo_next", "x", "a/../b", "73b4f08c", "nemo\nx"]);
    expect(w).toEqual(expect.arrayContaining(["pull request", "worktree", "manta ovh", "nemo next"]));
    expect(w.some((x) => /[^\p{L}\d ]/u.test(x) || x === "x" || x === "73b4f08c")).toBe(false);
    expect(favoured(Array.from({ length: 200 }, (_, i) => `name ${i}`)).length).toBeLessThanOrEqual(80);
  });
  test.each([
    ["Crée un work trait, puis fais un rebat sur main.", "Crée un worktree, puis fais un rebase sur main."],
    ["Regarde les lots du frontant et du baccan.", "Regarde les logs du frontend et du backend."],
    ["Type chèque d'abord, et ouvre une poule request quand la scie est verte.", "Typecheck d'abord, et ouvre une pull request quand la CI est verte."],
    ["Push la branche émerge quand la série est verte, ou quand la sille est verte.", "Push la branche et merge quand la CI est verte, ou quand la CI est verte."],
    ["Fais un commis dans ma lemme avec cloud code.", "Fais un commit dans Maalem avec Claude Code."],
  ])("%s", (heard, said) => expect(corrected(heard)).toBe(said));
  test("a sentence that has nothing to do with code comes out as said", () => {
    for (const s of ["J'ai commis une erreur.", "Il y a des lots de dix, et les lots de vingt.", "Le rendez-vous est pris, il rendait service.", "Il rebat les cartes.", "Un bac en plastique, mal en point.", "Mets-le dans ma poche.", "Le démon de midi.", "La série est finie.", "Une idée émerge.",
      "Ça le rendait fou.", "Vous me le rendez demain ?", "Regarde la CI. Ensuite on merge.", "Lance la CI.", "Il faut que je change l'eau du bocal.", "C'est dans la poche ça marche.", "La SCI est créée.",
      "La scie est cassée.", "On traite les lots un par un.", "Les lots du fournisseur sont là.", "Le type tchèque est parti.", "Il le rebat au tennis.", "Un commis de cuisine.", "Une branche émerge du sol."]) expect(corrected(s)).toBe(s);
  });
});

test("the native library of this system loads", async () => {
  expect(engineInstalled()).toBe(true);
  const sherpa = (await import("sherpa-onnx-node")).default;
  expect(sherpa.version).toMatch(/^\d/);
});
