import { availableParallelism } from "node:os";
import path from "node:path";
import sherpa from "sherpa-onnx-node";
import { sentenceEnds } from "./sentences.js";
import type { Heard } from "./take.js";

/**
 * Writes down recordings, in a process of its own: the model takes 0.6 to 1.4 GB while it is loaded, and a native library that crashes
 * must not take the daemon and its agents with it. Started by `engine.ts` with the model's folder; talks through Bun's IPC.
 */
export type Asked = { id: number; samples: Int16Array; rate: number; words: string[] };
export type Answered = { ready: true } | ({ id: number } & Heard) | { id: number; error: string };

const dir = process.argv[2]!;
const file = (name: string) => path.join(dir, name);
const say = (m: Answered) => process.send!(m);

const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16_000, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), joiner: file("joiner.int8.onnx") },
    tokens: file("tokens.txt"),
    modelType: "nemo_transducer",
    modelingUnit: "bpe",
    bpeVocab: file("bpe.vocab"),
    numThreads: Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))),
  },
  // The only way of reading that takes words to favour. Two paths: four cost more, for hardly any word more.
  decodingMethod: "modified_beam_search",
  maxActivePaths: 2,
  hotwordsScore: 3,
});

function write(m: Asked): Heard {
  const stream = recognizer.createStream(m.words.join("/"));
  stream.acceptWaveform({ sampleRate: m.rate, samples: Float32Array.from(m.samples, (v) => v / 32_768) });
  recognizer.decode(stream);
  const r = recognizer.getResult(stream);
  return { text: r.text.trimStart(), ends: sentenceEnds(r.tokens, r.timestamps, m.rate) };
}

process.on("message", (m: Asked) => {
  try {
    say({ id: m.id, ...write(m) });
  } catch (e) {
    say({ id: m.id, error: e instanceof Error ? e.message : String(e) });
  }
});
process.on("disconnect", () => process.exit(0));
say({ ready: true });
