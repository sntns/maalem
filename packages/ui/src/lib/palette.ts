import { ref } from "vue";
import type { SessionSummary } from "@maalem/protocol";
import { fold } from "@/lib/attention";

/**
 * The files of the palette (⌘P): names that start with the query, then names that hold it, then paths that hold it;
 * among equals the shorter name first. Case and accents do not count. At most `max`.
 */
// a file list is replaced as a whole, never changed in place: its folded paths are computed once, not on every keystroke
const folded = new WeakMap<string[], string[]>();
export function rankFiles(files: string[], query: string, max = 50): string[] {
  const q = fold(query.trim());
  if (!q) return files.slice(0, max);
  let all = folded.get(files);
  if (!all) folded.set(files, (all = files.map(fold)));
  const ranked: { path: string; tier: number; name: number }[] = [];
  for (let i = 0; i < files.length; i++) {
    const p = all[i]!;
    const name = p.slice(p.lastIndexOf("/") + 1);
    const tier = name.startsWith(q) ? 0 : name.includes(q) ? 1 : p.includes(q) ? 2 : -1;
    if (tier >= 0) ranked.push({ path: files[i]!, tier, name: name.length });
  }
  ranked.sort((a, b) => a.tier - b.tier || a.name - b.name || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return ranked.slice(0, max).map((r) => r.path);
}

/** Where ⌃Tab goes: the session left last, if it is still listed, open, and not the one on screen. */
export function previousSession(previousId: string | undefined, currentId: string | undefined, sessions: SessionSummary[]): string | undefined {
  if (!previousId || previousId === currentId) return undefined;
  return sessions.some((s) => s.id === previousId && s.state !== "closed") ? previousId : undefined;
}

/** What a key does to the palette: open it (⌘K), list the files (⌘P), go back to the previous session (⌃Tab, desktop app only). */
export type PaletteKey = "palette" | "files" | "previous" | null;
interface Keys { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; repeat: boolean }
export function paletteKey(e: Keys, o: { isMac: boolean; desktop: boolean }): PaletteKey {
  if (e.repeat || e.shiftKey || e.altKey) return null;
  if (o.desktop && e.ctrlKey && !e.metaKey && e.key === "Tab") return "previous";
  // ⌘ on a Mac, Ctrl elsewhere: Ctrl+K and Ctrl+P are text bindings in a Mac field
  if (!(o.isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return null;
  const key = e.key.toLowerCase();
  return key === "k" ? "palette" : key === "p" ? "files" : null;
}

/** Opens the palette from elsewhere (the header's "all sessions"): the component shows it and clears this. */
export const paletteAsked = ref<"" | "sessions" | "files">("");
