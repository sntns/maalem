/**
 * Sub-sessions under the session that started them (`parentId`, set when an agent starts one through Maalem's tools). Pure: the
 * palette (and later the rail) draw the rows it gives.
 */
export interface Node {
  id: string;
  parentId?: string | undefined;
}
export interface TreeRow<T> {
  session: T;
  /** 0 at the top, 1 for a sub-session, 2 for its own… */
  depth: number;
}

/**
 * Each sub-session right under its parent (and its own under it), in the order given; a session whose parent is not in the list
 * stays where it was, at the top. A loop in the parents (a broken log) never hangs nor drops a session: its members go to the top.
 */
export function sessionTree<T extends Node>(sessions: readonly T[]): TreeRow<T>[] {
  const ids = new Set(sessions.map((s) => s.id));
  const children = new Map<string, T[]>();
  const tops: T[] = [];
  for (const s of sessions) {
    if (s.parentId && s.parentId !== s.id && ids.has(s.parentId) && !inLoop(s, sessions)) children.set(s.parentId, [...(children.get(s.parentId) ?? []), s]);
    else tops.push(s);
  }
  const out: TreeRow<T>[] = [];
  const walk = (s: T, depth: number) => {
    out.push({ session: s, depth });
    for (const c of children.get(s.id) ?? []) walk(c, depth + 1);
  };
  for (const s of tops) walk(s, 0);
  return out;
}

/** Following the parents from `s` comes back to it. */
function inLoop(s: Node, sessions: readonly Node[]): boolean {
  const byId = new Map(sessions.map((x) => [x.id, x]));
  const seen = new Set([s.id]);
  for (let p = s.parentId ? byId.get(s.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) {
    if (seen.has(p.id)) return true;
    seen.add(p.id);
  }
  return false;
}

/** The session that started `s`, when it is among `sessions`. */
export function parentOf<T extends Node>(s: Node, sessions: readonly T[]): T | undefined {
  return s.parentId ? sessions.find((x) => x.id === s.parentId) : undefined;
}
