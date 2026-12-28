import type { DiffFile } from "./diff";

/*
 * The Review's list of files beside the Transcript (pure, tested): grouped by folder, the part every path shares left out, what
 * changed most first and tests last, long groups folded so that the first file's diff is in sight under the list.
 */

type File = Pick<DiffFile, "path" | "adds" | "dels">;
export interface FileGroup<T extends File = DiffFile> {
  /** The folder's whole path; "" for the root. */
  dir: string;
  /** What is shown of it: "ui / components"; "" for the root. */
  label: string;
  files: T[];
}

export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const isTestFile = (path: string) => /[._-](?:test|spec)\.[^./]+$|(?:^|\/)(?:tests?|__tests__)\//.test(path);

/** The folder's name without the start all of them share, and without a `src` that is all its parent holds here. */
function labelOf(dir: string, dirs: string[]): string {
  const parts = dir.split("/");
  const others = dirs.map((d) => d.split("/"));
  let shared = 0;
  while (others.every((o) => o.length > shared && o[shared] === parts[shared])) shared++;
  const kept = parts.filter((name, i) => {
    if (i < shared) return false;
    if (name !== "src" || i === 0) return true;
    // `src` tells nothing when nothing beside it changed
    const parent = `${parts.slice(0, i).join("/")}/`;
    return dirs.some((d) => `${d}/`.startsWith(parent) && !`${d}/`.startsWith(`${parent}src/`));
  });
  return (kept.length ? kept : parts.slice(-1)).join(" / ");
}

/** The labels, less a top folder that several groups are in (`packages`), as long as each still names one folder only. */
function labelsOf(dirs: string[]): Map<string, string> {
  const labels = new Map(dirs.map((d) => [d, labelOf(d, dirs)]));
  if (new Set(dirs.map((d) => d.split("/")[0])).size < 2) return labels; // it went already, as the start they all share
  for (const top of new Set([...labels.values()].map((l) => l.split(" / ")[0]!))) {
    const under = [...labels].filter(([, l]) => l.startsWith(`${top} / `));
    if (under.length < 2) continue;
    const shorter = new Map([...labels, ...under.map(([d, l]) => [d, l.slice(top.length + 3)] as const)]);
    if (new Set(shorter.values()).size === labels.size) for (const [d, l] of shorter) labels.set(d, l);
  }
  return labels;
}

const size = (f: File) => f.adds + f.dels;
/** Code before tests, then the biggest change first. */
const byWeight = (a: File, b: File) => Number(isTestFile(a.path)) - Number(isTestFile(b.path)) || size(b) - size(a) || a.path.localeCompare(b.path);

export function groupFiles<T extends File>(files: T[]): FileGroup<T>[] {
  const byDir = new Map<string, T[]>();
  for (const f of files) byDir.set(dirOf(f.path), [...(byDir.get(dirOf(f.path)) ?? []), f]);
  const labels = labelsOf([...byDir.keys()].filter(Boolean));
  return [...byDir]
    .map(([dir, list]) => ({ dir, label: labels.get(dir) ?? "", files: list.sort(byWeight) }))
    .sort((a, b) => byWeight(a.files[0]!, b.files[0]!));
}

export interface GroupRows<T extends File> {
  group: FileGroup<T>;
  /** The files listed; none for a group folded to its name. */
  files: T[];
  /** Files left out, and how many of them are tests. */
  more: number;
  tests: number;
}

/** Up to so many lines the list is whole. */
const WHOLE = 14;
/** Else the first groups, by their main files, in about so many lines. */
const ROOM = 11;

/** What the list shows: `opened` holds the folders unfolded by the person, `all` says that the line of the other folders was. */
export function foldGroups<T extends File>(groups: FileGroup<T>[], opened: ReadonlySet<string>, all: boolean): { shown: GroupRows<T>[]; rest: FileGroup<T>[] } {
  const whole = groups.reduce((n, g) => n + g.files.length + 1, 0) <= WHOLE;
  const shown: GroupRows<T>[] = [];
  const rest: FileGroup<T>[] = [];
  let room = ROOM;
  for (const [i, group] of groups.entries()) {
    const n = group.files.length;
    let take = whole || opened.has(group.dir) ? n : i ? 2 : 3;
    if (n - take === 1) take = n; // "1 more" takes the line of the file itself
    const lines = 1 + Math.min(take, n) + (n > take ? 1 : 0);
    if (!whole && !opened.has(group.dir) && (rest.length || lines > room)) {
      rest.push(group);
      continue;
    }
    if (!opened.has(group.dir)) room -= lines;
    const files = group.files.slice(0, take);
    const left = group.files.slice(take);
    shown.push({ group, files, more: left.length, tests: left.filter((f) => isTestFile(f.path)).length });
  }
  // the others are one line together; unfolded, or when there is only one, a line each
  if (!all && rest.length > 1) return { shown, rest };
  shown.push(...rest.map((group) => ({ group, files: [], more: group.files.length, tests: 0 })));
  const at = new Map(groups.map((g, i) => [g.dir, i]));
  return { shown: shown.sort((a, b) => at.get(a.group.dir)! - at.get(b.group.dir)!), rest: [] };
}
