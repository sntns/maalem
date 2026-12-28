/** The part of sherpa-onnx-node that is used here: the package carries no types. */
declare module "sherpa-onnx-node" {
  interface Stream { acceptWaveform(w: { sampleRate: number; samples: Float32Array }): void }
  class OfflineRecognizer {
    constructor(config: Record<string, unknown>);
    createStream(hotwords?: string): Stream;
    decode(stream: Stream): void;
    getResult(stream: Stream): { text: string; tokens: string[]; timestamps: number[] };
  }
  const sherpa: { OfflineRecognizer: typeof OfflineRecognizer; version: string };
  export default sherpa;
}
