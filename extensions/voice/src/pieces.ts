/** A long recording is read in pieces: the model's cost and memory grow faster than what it is given. */
const PIECE_SECONDS = 30;
/** A piece is cut at the quietest moment of its last seconds, between two words rather than inside one. */
const LOOK_BACK_SECONDS = 10;

/** The engine aborts, process and all, on next to no sound. */
const SHORTEST_SECONDS = 0.1;

export function pieces(samples: Float32Array, rate: number): Float32Array[] {
  const out: Float32Array[] = [];
  const most = PIECE_SECONDS * rate, frame = Math.round(rate / 10);
  let from = 0;
  while (samples.length - from > most) {
    let cut = from + most, quietest = Infinity;
    for (let at = from + most - LOOK_BACK_SECONDS * rate; at + frame <= from + most; at += frame) {
      let loud = 0;
      for (let i = at; i < at + frame; i++) loud += samples[i]! * samples[i]!;
      if (loud <= quietest) { // the latest of equals: longer pieces read better
        quietest = loud;
        cut = at + frame / 2;
      }
    }
    out.push(samples.subarray(from, Math.round(cut)));
    from = Math.round(cut);
  }
  out.push(samples.subarray(from));
  return out.filter((p) => p.length >= SHORTEST_SECONDS * rate);
}
