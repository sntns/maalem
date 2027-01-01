import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { MissingFolder, RepoInfo } from "@maalem/protocol";
import { commitOf, git } from "./git.js";
import { gitPlace } from "./git-place.js";
import type { Mount } from "./worktree-files.js";

// Folders Maalem remembers and no longer finds: data brought from another machine, a repository moved or deleted, a disk that is not
// there. Nothing here is done by itself: the page says what is missing, a person decides.

/** The registered repositories as the pages see them: with which ones have no folder here any more. */
export const withMissing = (repos: RepoInfo[]): RepoInfo[] => repos.map((r) => (existsSync(r.path) ? r : { ...r, missing: true }));

/** A worktree one can no longer work in: it is gone, or the repository it belongs to is, and git with it. */
export const isGone = (m: Mount): boolean => !existsSync(m.dir) || (!existsSync(m.repoRoot) && !gitPlace(m.dir));

/** The folder of a worktree that has a branch checked out, if it is still there. */
async function checkedOutIn(repoRoot: string, branch: string): Promise<string | undefined> {
  for (const block of (await git(repoRoot, ["worktree", "list", "--porcelain"])).split("\n\n")) {
    const lines = block.split("\n");
    const dir = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (dir && lines.includes(`branch refs/heads/${branch}`) && existsSync(dir)) return dir;
  }
  return undefined;
}

/** The worktrees of a session that are gone, and what stands in the way of making each again. */
export async function missingFolders(mounts: readonly Mount[]): Promise<MissingFolder[]> {
  const gone = mounts.filter(isGone);
  return Promise.all(gone.map(async (m): Promise<MissingFolder> => {
    const is = (why: MissingFolder["why"], at?: string): MissingFolder => ({ name: m.name, repoId: m.repoId, dir: m.dir, branch: m.branch, why, ...(at ? { at } : {}) });
    if (!existsSync(m.repoRoot)) return is("repository", m.repoRoot);
    if (!(await commitOf(m.repoRoot, `refs/heads/${m.branch}`).then(() => true, () => false))) return is("branch");
    const taken = await checkedOutIn(m.repoRoot, m.branch).catch(() => undefined);
    return taken ? is("elsewhere", taken) : is("worktree");
  }));
}

/** One sentence for the places that only have an error to show; the page explains it in the person's language. */
export const sayMissing = (list: readonly MissingFolder[]): string =>
  `this session cannot go on: ${list.map((f) => (f.why === "repository" ? `the repository "${f.name}" has no folder on this machine any more (${f.at})` : `its folder for "${f.name}" is missing (${f.dir})`)).join("; ")}`;

/** A session cannot be resumed: worktrees of its own are gone. */
export class FoldersMissing extends Error {
  constructor(readonly folders: MissingFolder[]) {
    super(sayMissing(folders));
    this.name = "FoldersMissing";
  }
}

/**
 * Where a session's worktrees can be made again: where they were, so that the agent finds its conversation back (it is kept by folder),
 * or where a new session would have them when that place cannot exist here (the home folder of another machine).
 */
async function placeFor(s: { id: string; cwd: string; mounts: readonly Mount[] }, dataDir: string): Promise<{ cwd: string; dirs: string[] }> {
  const same = { cwd: s.cwd, dirs: s.mounts.map((m) => m.dir) };
  if (existsSync(s.cwd)) return same;
  if (await mkdir(path.dirname(s.cwd), { recursive: true }).then(() => true, () => false)) return same;
  if (s.mounts.length > 1) {
    const cwd = path.join(dataDir, "sessions", s.id);
    return { cwd, dirs: s.mounts.map((m) => path.join(cwd, m.name)) };
  }
  const root = s.mounts[0]!.repoRoot;
  const cwd = path.join(path.dirname(root), ".maalem-worktrees", path.basename(root), s.id);
  return { cwd, dirs: [cwd] };
}

/** Makes the missing worktrees of a session again, each on its branch as it was left. All of them or none. Returns where everything is. */
export async function remakeFolders(s: { id: string; cwd: string; mounts: readonly Mount[] }, dataDir: string): Promise<{ cwd: string; dirs: string[] }> {
  const gone = await missingFolders(s.mounts);
  const stuck = gone.filter((f) => f.why !== "worktree");
  if (stuck.length) throw new FoldersMissing(stuck);
  const place = await placeFor(s, dataDir);
  const made: { root: string; dir: string }[] = [];
  try {
    for (const [i, m] of s.mounts.entries()) {
      const dir = place.dirs[i]!;
      if (existsSync(m.dir)) continue;
      if (existsSync(dir)) throw new Error(`there is already something in ${dir}`);
      // -f: git still has the lost folder on its list. That the branch is not checked out in another one was looked at just above
      await git(m.repoRoot, ["worktree", "add", "-f", dir, m.branch]);
      made.push({ root: m.repoRoot, dir });
    }
  } catch (err) {
    for (const x of made) await git(x.root, ["worktree", "remove", "--force", x.dir]).catch(() => {});
    throw err;
  }
  return place;
}

export interface RelocateDeps {
  repos(): RepoInfo[];
  rootOf(path: string): Promise<string>;
  /** The worktrees its sessions have, with the commit each began at. */
  mountsOf(repoId: string): { dir: string; base: string }[];
  /** Writes the new path, here and for the sessions. */
  move(repo: RepoInfo, to: string): void;
}

/**
 * A registered repository whose folder is gone goes on in another one: same workspaces, sessions and tasks. `unsure` (nothing was
 * changed): the folder does not look like the same repository, which only a person can settle (`anyway`). `where` may fetch it first.
 */
export async function relocateRepo(id: string, where: string | (() => Promise<string>), d: RelocateDeps, anyway = false): Promise<{ path: string; unsure?: true }> {
  const repo = d.repos().find((r) => r.id === id);
  if (!repo) throw new Error("unknown repository");
  if (existsSync(repo.path)) throw new Error(`the folder of "${repo.name}" is still there (${repo.path})`);
  const to = typeof where === "string" ? where : await where();
  if (!existsSync(to)) throw new Error(`there is no such folder: ${to}`);
  const root = await d.rootOf(to).catch(() => { throw new Error(`not a git repository: ${to}`); });
  const other = d.repos().find((r) => r.path === root);
  if (other) throw new Error(`this folder is already registered, as "${other.name}"`);
  const mounts = d.mountsOf(id);
  if (!anyway) {
    const known = await Promise.all([...new Set(mounts.map((m) => m.base))].map((c) => commitOf(root, c).then(() => true, () => false)));
    if (known.length ? !known.includes(true) : path.basename(root) !== path.basename(repo.path)) return { path: root, unsure: true };
  }
  d.move(repo, root);
  // a repository that was moved no longer knows its worktrees, nor they it: git joins them again. Harmless for one cloned anew
  const there = mounts.map((m) => m.dir).filter((x) => existsSync(x));
  if (there.length) await git(root, ["worktree", "repair", ...there]).catch(() => {});
  return { path: root };
}
