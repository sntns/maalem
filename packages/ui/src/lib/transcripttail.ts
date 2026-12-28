/**
 * Long sessions: render only the last `turns` turns (a turn starts at a user message) and let the reader ask for
 * older ones. Returns the index of the first block to show and how many turns are hidden before it.
 */
export function tailStart(blocks: { kind: string; item?: { kind: string } }[], turns: number): { start: number; hiddenTurns: number } {
  const users: number[] = [];
  blocks.forEach((b, i) => {
    if (b.kind === "item" && b.item?.kind === "user") users.push(i);
  });
  if (users.length <= turns) return { start: 0, hiddenTurns: 0 };
  return { start: users[users.length - turns]!, hiddenTurns: users.length - turns };
}

/** How many turns `tailStart` must draw for the block at `index` to be on the page (every one when it is before the first message). */
export function turnsToShow(blocks: { kind: string; item?: { kind: string } }[], index: number): number {
  let turns = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i]!;
    if (b.kind === "item" && b.item?.kind === "user") {
      turns++;
      if (i <= index) return turns;
    }
  }
  return Number.MAX_SAFE_INTEGER;
}
