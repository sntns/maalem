import { existsSync } from "node:fs";
import path from "node:path";
import { defineExtension } from "@maalem/ext-api";
import type { SpeechState } from "@maalem/protocol";
import { SpeechEngine } from "./engine.js";
import { PARAKEET, SpeechModel } from "./model.js";
import { Take } from "./take.js";
import { corrected, favoured } from "./trade.js";

/** The worker: beside the bundled daemon in the packaged app (`scripts/stage-desktop.ts`), its source otherwise. */
const worker = ["voice-worker.js", "worker.ts"].map((f) => path.join(import.meta.dir, f)).find((f) => existsSync(f));
/** Is the native library of this system and processor installed? */
export function engineInstalled(from = import.meta.dir): boolean {
  try {
    const at = Bun.resolveSync("sherpa-onnx-node", from);
    Bun.resolveSync(`sherpa-onnx-${process.platform === "win32" ? "win" : process.platform}-${process.arch}/package.json`, path.dirname(at));
    return true;
  } catch {
    return false;
  }
}

/** Dictation with a model that runs here: no key, no service, and what is said does not leave the daemon's machine. */
export default defineExtension({
  id: "voice",
  name: "Voice",
  version: "0.0.0",
  description: "Dictation: turns speech into text on this machine",
  activate(ctx) {
    if (!worker || !engineInstalled()) {
      ctx.log("dictation is not available on this system");
      return {};
    }
    const told = new Set<(s: SpeechState) => void>();
    const model = new SpeechModel(path.join(ctx.dataDir, "voice", "parakeet-tdt-0.6b-v3"), PARAKEET, (s) => told.forEach((f) => f(s)));
    const engine = new SpeechEngine({ command: [process.execPath, worker, model.dir], log: ctx.log });
    const ready = () => model.state().is === "ready";
    return {
      speech: {
        state: () => model.state(),
        watch: (f) => void told.add(f),
        install: () => model.install(),
        warm: () => void (ready() && engine.warm()),
        listen: (rate, words) => {
          const names = favoured(words);
          return new Take(rate, (samples) => (ready() ? engine.write(samples, rate, names) : Promise.reject(new Error("the speech model is not installed"))), corrected);
        },
      },
      dispose: () => {
        model.dispose();
        engine.dispose();
      },
    };
  },
});
