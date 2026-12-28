import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { open, rename, rm, statfs } from "node:fs/promises";
import path from "node:path";
import type { SpeechState } from "@maalem/protocol";

export interface ModelFile { name: string; bytes: number; sha256: string }
export interface ModelSource { base: string; files: readonly ModelFile[] }

/**
 * Parakeet TDT 0.6B v3 (NVIDIA, CC-BY-4.0), 25 European languages it tells apart by itself, converted for sherpa-onnx. One commit of its
 * repository, and the digest of each file: what is loaded is what was tried.
 */
export const PARAKEET: ModelSource = {
  base: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0/",
  files: [
    { name: "tokens.txt", bytes: 93_939, sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
    { name: "bpe.vocab", bytes: 117_408, sha256: "41d5e71b3591642eff088151efd7acd4e750124cc0054c8ba9fa3245187a4804" },
    { name: "joiner.int8.onnx", bytes: 6_355_277, sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98" },
    { name: "decoder.int8.onnx", bytes: 11_845_274, sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5" },
    { name: "encoder.int8.onnx", bytes: 653_312_901, sha256: "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f" },
  ],
};
/** Left free on the disk once the model is there. */
const SPARE = 500_000_000;
const TELL_EVERY = 500;
/** No byte for this long: the download is given up (it goes on from there when asked again). */
const STALLED = 30_000;

const sizeOf = (p: string) => statSync(p, { throwIfNoEntry: false })?.size ?? 0;
async function digest(p: string): Promise<string> {
  const h = createHash("sha256");
  for await (const part of createReadStream(p)) h.update(part as Buffer);
  return h.digest("hex");
}

/** The model's files on this machine: there, or fetched once. A file only takes its name when its digest is right. */
export class SpeechModel {
  private now: SpeechState;
  private running?: Promise<void>;
  private readonly stop = new AbortController();

  constructor(readonly dir: string, private readonly source: ModelSource, private readonly changed: (s: SpeechState) => void) {
    this.now = this.there() ? { is: "ready" } : { is: "missing", bytes: this.bytes };
  }
  private get bytes(): number {
    return this.source.files.reduce((n, f) => n + f.bytes, 0);
  }
  private there(): boolean {
    return this.source.files.every((f) => sizeOf(path.join(this.dir, f.name)) === f.bytes);
  }
  state(): SpeechState {
    return this.now;
  }
  private say(s: SpeechState): void {
    this.now = s;
    this.changed(s);
  }

  /** Fetches what is missing; asked twice, it is one download. Never throws: the state says what happened. */
  install(): Promise<void> {
    if (this.now.is === "ready") return Promise.resolve();
    return (this.running ??= this.fetchAll()
      .then(() => this.say({ is: "ready" }), (e: unknown) => this.say({ is: "missing", bytes: this.bytes, error: e instanceof Error ? e.message : String(e) }))
      .finally(() => (this.running = undefined)));
  }
  dispose(): void {
    this.stop.abort();
  }

  private async fetchAll(): Promise<void> {
    mkdirSync(this.dir, { recursive: true });
    const missing = this.source.files.filter((f) => sizeOf(path.join(this.dir, f.name)) !== f.bytes);
    const have = () => this.source.files.reduce((n, f) => n + (existsSync(path.join(this.dir, f.name)) ? f.bytes : sizeOf(path.join(this.dir, `${f.name}.part`))), 0);
    let got = have();
    this.say({ is: "downloading", bytes: this.bytes, got });
    const disk = await statfs(this.dir).catch(() => undefined);
    if (disk && disk.bavail * disk.bsize < this.bytes - got + SPARE) throw new Error("not enough free disk space");
    let told = Date.now();
    for (const f of missing) {
      await this.fetchOne(f, (n) => {
        got += n;
        if (Date.now() - told < TELL_EVERY) return;
        told = Date.now();
        this.say({ is: "downloading", bytes: this.bytes, got });
      });
      got = have();
    }
  }

  private async fetchOne(f: ModelFile, more: (bytes: number) => void): Promise<void> {
    const to = path.join(this.dir, f.name), part = `${to}.part`;
    let from = sizeOf(part);
    if (from > f.bytes) from = 0;
    if (from < f.bytes) {
      const quiet = new AbortController();
      let timer = setTimeout(() => quiet.abort(), STALLED);
      const file = await open(part, from ? "a" : "w");
      try {
        const res = await fetch(new URL(f.name, this.source.base), { ...(from ? { headers: { range: `bytes=${from}-` } } : {}), signal: AbortSignal.any([this.stop.signal, quiet.signal]) });
        if (!res.ok || !res.body) throw new Error(`the model could not be fetched (HTTP ${res.status})`);
        if (from && res.status !== 206) { // it sends everything again
          await file.truncate(0);
          more(-from);
          from = 0;
        }
        for await (const bytes of res.body) {
          clearTimeout(timer);
          timer = setTimeout(() => quiet.abort(), STALLED);
          from += bytes.length;
          if (from > f.bytes) throw new Error(`${f.name} is not the expected file`);
          await file.write(bytes);
          more(bytes.length);
        }
      } catch (e) {
        throw quiet.signal.aborted ? new Error("the download stopped: no answer") : e;
      } finally {
        clearTimeout(timer);
        await file.close();
      }
    }
    if (sizeOf(part) < f.bytes) throw new Error("the download was cut");
    if ((await digest(part)) !== f.sha256) {
      await rm(part, { force: true });
      throw new Error(`${f.name} is not the expected file`);
    }
    await rename(part, to);
  }
}
