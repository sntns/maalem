import { existsSync, realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eventAs, startsTurn, type OutsideWork, type SessionEvent } from "@maalem/protocol";
import { folderChanges, read } from "./folder-changes.js";
import { defaultRefs, notLanded } from "./review-diff.js";

/**
 * Work an agent does outside its session's folders, in another checkout of the same repositories (a `git worktree add` of its own, the
 * main checkout): the person reads nothing of it on the session's page. It is looked for when a turn ends, and a folder counts when both
 * agree: the turn's tools name it, and git has something recent there that the default branch lacks. Those folders are only read.
 */

/** Folders told for one session: the last ones it worked in. */
const PER_SESSION = 5;

export interface OutsideSession { cwd: string; mounts: readonly { name: string; dir: string; repoRoot: string }[]; events: readonly SessionEvent[] }

/** What the tools of the turn that just ended said: the commands run, and the files written with an editing tool. */
export function turnTools(events: readonly SessionEvent[]): { since: number; commands: string[]; edited: string[] } {
  let from = events.length;
  while (from > 0 && !startsTurn(events[from - 1]!)) from--;
  const since = events[Math.max(0, from - 1)]?.ts ?? 0;
  const commands = new Set<string>(), edited = new Set<string>(), editing = new Set<string>();
  for (const e of events.slice(from)) {
    const u = eventAs(e, "update")?.data as { toolCallId?: string; kind?: string; rawInput?: { command?: unknown; file_path?: unknown } | null; locations?: { path?: unknown }[] | null } | undefined;
    if (!u?.toolCallId) continue;
    if (typeof u.rawInput?.command === "string") commands.add(u.rawInput.command);
    if (u.kind === "edit" || u.kind === "delete" || u.kind === "move") editing.add(u.toolCallId);
    if (!editing.has(u.toolCallId)) continue;
    for (const p of [u.rawInput?.file_path, ...(Array.isArray(u.locations) ? u.locations.map((l) => l?.path) : [])]) if (typeof p === "string") edited.add(p);
  }
  return { since, commands: [...commands], edited: [...edited] };
}

const inside = (dir: string, p: string) => p === dir || p.startsWith(dir + path.sep);
/** The ways a command writes a folder: whole, from the home folder, without macOS's /private, or from where the agent runs. */
const spellings = (dir: string, cwd: string, home: string) =>
  [dir, inside(home, dir) ? `~${dir.slice(home.length)}` : "", /^\/private\/(tmp|var)\//.test(dir) ? dir.slice("/private".length) : "", path.relative(cwd, dir)].filter((x) => x.length > 2 && x.includes("/"));

/** Which of these folders the turn named. The most precise one wins: a file of a worktree kept inside the main checkout is not the main checkout's. */
export function foldersNamed(tools: { commands: string[]; edited: string[] }, folders: readonly string[], cwd: string, home = os.homedir()): Set<string> {
  const out = new Set<string>();
  const longest = [...folders].sort((a, b) => b.length - a.length);
  for (const p of tools.edited) {
    const dir = longest.find((d) => inside(d, path.resolve(cwd, p)));
    if (dir) out.add(dir);
  }
  const ways = longest.flatMap((dir) => spellings(dir, cwd, home).map((as) => ({ dir, as }))).sort((a, b) => b.as.length - a.as.length);
  for (const c of tools.commands) {
    let left = c;
    for (const { dir, as } of ways) {
      const parts = left.split(as);
      const named = parts.slice(1).some((after, i) => !/^[\w.-]/.test(after) && !/[\w.~/-]$/.test(parts[i]!));
      if (!named) continue;
      out.add(dir);
      left = parts.join("\0"); // read once: not again as the folder around it
    }
  }
  return out;
}

/** The checkouts of a repository that are there: its main one and every worktree made of it. */
export async function checkoutsOf(repoRoot: string): Promise<string[]> {
  const list = await read(repoRoot, ["worktree", "list", "--porcelain"]).catch(() => "");
  return list.split("\n").flatMap((l) => (l.startsWith("worktree ") ? [real(l.slice("worktree ".length))] : [])).filter((d) => existsSync(d));
}

/** What a folder holds that the default branch does not have, or nothing. */
export async function workIn(dir: string, mount: string): Promise<{ work: OutsideWork; paths: string[] } | undefined> {
  const f = await folderChanges({ id: dir, name: path.basename(dir), dir });
  if (f.error) return undefined;
  // committed here, and on the default branch too: by a squash merge, or a merge made on this machine and not pushed yet
  const run = (args: string[]) => read(dir, args);
  const committed = f.files.filter((x) => !x.pending).map((x) => x.path);
  const landed = committed.length ? await notLanded(run, await defaultRefs(run), committed).then((l) => { const left = new Set(l); return new Set(committed.filter((p) => !left.has(p))); }, () => new Set<string>()) : new Set<string>();
  const files = f.files.filter((x) => !x.onMain && !landed.has(x.path));
  if (!files.length) return undefined;
  return { work: { dir, name: path.basename(dir), mount, ...(f.branch ? { branch: f.branch } : {}), files: files.length }, paths: files.map((x) => x.path) };
}

/** Was one of these files written, or something committed there, since then? */
async function touchedSince(dir: string, paths: string[], since: number): Promise<boolean> {
  const at = Math.floor(since / 1000) * 1000; // git counts in seconds
  const moved = Number((await read(dir, ["log", "-g", "-1", "--format=%gd", "--date=unix", "HEAD"]).catch(() => "")).match(/@\{(\d+)\}/)?.[1] ?? 0) * 1000;
  if (moved >= at) return true;
  for (const p of paths) if (await stat(path.join(dir, p)).then((s) => s.mtimeMs >= at, () => false)) return true;
  return false;
}

/** The folder itself, whatever link leads to it: git tells real paths, a session's may go through one. */
const real = (dir: string) => {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir); // gone
  }
};

/** The folders an earlier turn was told for, the last ones. */
export function toldFolders(events: readonly SessionEvent[]): { dir: string; mount: string }[] {
  const out = new Map<string, string>();
  for (const e of events) {
    const d = eventAs(e, "outside_work")?.data;
    if (typeof d?.dir !== "string") continue;
    out.delete(d.dir); // told again: among the last ones
    out.set(d.dir, d.mount);
  }
  return [...out].slice(-PER_SESSION).map(([dir, mount]) => ({ dir, mount }));
}

/** The folders the turn that just ended worked in, outside the session's own and those of every other session (`taken`), not told yet. */
export async function outsideWork(s: OutsideSession, taken: readonly string[]): Promise<OutsideWork[]> {
  const tools = turnTools(s.events);
  if (!tools.commands.length && !tools.edited.length) return [];
  const own = s.mounts.map((m) => real(m.dir));
  const told = new Set(toldFolders(s.events).map((f) => f.dir));
  const mountOf = new Map<string, string>();
  for (const m of s.mounts) for (const dir of await checkoutsOf(m.repoRoot)) if (!mountOf.has(dir)) mountOf.set(dir, m.name);
  const others = new Set([...own, ...taken.map(real)]);
  const out: OutsideWork[] = [];
  for (const dir of foldersNamed(tools, [...new Set([...own, ...mountOf.keys()])], real(s.cwd))) {
    if (others.has(dir) || told.has(dir)) continue;
    const found = await workIn(dir, mountOf.get(dir)!);
    if (found && (await touchedSince(dir, found.paths, tools.since))) out.push(found.work);
  }
  return out;
}

/** What the folders told before hold now: one that landed, was removed or became a session's own is left out. */
export async function outsideNow(events: readonly SessionEvent[], taken: readonly string[]): Promise<OutsideWork[]> {
  const held = new Set(taken.map(real));
  const all = await Promise.all(toldFolders(events).map(async ({ dir, mount }) => (held.has(dir) || !existsSync(dir) ? undefined : workIn(dir, mount))));
  return all.flatMap((w) => w?.work ?? []);
}
