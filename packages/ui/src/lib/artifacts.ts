import { eventAs, type SessionEvent } from "@maalem/protocol";
import type { TranscriptItem } from "./transcript";

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i;
const DOCUMENT = /\.(pdf|html?|md|markdown)$/i;

/**
 * The files a session wrote, landed on the default branch or not: those its turns wrote and still there (`there`), and what it
 * changes now (the only thing known of a session from before its turns were kept).
 */
export function writtenFiles(changed: Record<string, "A" | "M">, events: readonly SessionEvent[], there: readonly string[], several: boolean): Record<string, "A" | "M"> {
  const out = { ...changed };
  let exists: Set<string> | undefined;
  for (const e of events) {
    for (const p of eventAs(e, "turn_changes")?.data.parts ?? []) {
      for (const f of p.files ?? []) {
        const path = several ? `${p.mount}/${f.path}` : f.path;
        if (f.incoming || f.status === "D" || out[path]) continue;
        exists ??= new Set(there);
        if (exists.has(path)) out[path] = f.status;
      }
    }
  }
  return out;
}

/** The same, from what the page holds of a session. */
export const writtenBy = (
  store: { changedFiles: Record<string, Record<string, "A" | "M">>; events: Record<string, SessionEvent[]>; files: Record<string, string[]>; sessions: readonly { id: string; mounts: readonly unknown[] }[] },
  id: string,
) => writtenFiles(store.changedFiles[id] ?? {}, store.events[id] ?? [], store.files[id] ?? [], (store.sessions.find((s) => s.id === id)?.mounts.length ?? 0) > 1);

export function viewableFiles(changed: Record<string, "A" | "M">): { path: string; image: boolean }[] {
  return Object.keys(changed)
    .filter((p) => IMAGE.test(p) || DOCUMENT.test(p))
    .sort()
    .map((path) => ({ path, image: IMAGE.test(path) }));
}

/** The tool calls (subagents' included) that returned pictures, oldest first. */
export function imageCalls(items: readonly TranscriptItem[]): { id: string; label: string }[] {
  return items.flatMap((i) => {
    if (i.kind !== "tool") return [];
    const own = i.images && i.id ? [{ id: i.id, label: i.path ?? i.title }] : [];
    return [...own, ...imageCalls(i.children)];
  });
}
