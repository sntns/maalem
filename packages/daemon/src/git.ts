import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/**
 * Hooks are programs of the repository, and the daemon is not confined: where agents are confined, the files a hook runs
 * (a tracked `.husky/`, for instance) are theirs to write, so no hook runs in those folders. The app says which they are.
 */
let noHooks: (cwd: string) => boolean = () => false;
export const setHookGuard = (guard: (cwd: string) => boolean) => void (noHooks = guard);
export const hookArgs = (cwd: string): string[] => (noHooks(cwd) ? ["-c", "core.hooksPath=/dev/null"] : []);

export async function git(cwd: string, args: string[], env?: Record<string, string>): Promise<string> {
  const { stdout } = await execFileP("git", [...hookArgs(cwd), ...args], { cwd, maxBuffer: 64 * 1024 * 1024, ...(env ? { env: { ...process.env, ...env } } : {}) }).catch((err: NodeJS.ErrnoException) => {
    // a working folder that is gone fails as if git itself were: "ENOENT: no such file or directory, posix_spawn 'git'"
    if (err.code === "ENOENT" && !existsSync(cwd)) throw new Error(`the folder ${cwd} is not on this machine any more`, { cause: err });
    throw err;
  });
  return stdout;
}

export interface Worktree {
  repoRoot: string;
  dir: string;
  branch: string;
  base: string; // commit the session branched from
}

/** Canonical top-level of the git repository containing `p` (throws if it is not one). */
export async function repoRootOf(p: string): Promise<string> {
  return (await git(p, ["rev-parse", "--show-toplevel"])).trim();
}

/** Where the branches of a checkout live: the same for a repository and every worktree of it. */
export const gitDirOf = async (dir: string) => (await git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim();

/** The commit a name points to (throws when there is none). */
export const commitOf = async (dir: string, ref: string) => (await git(dir, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();

/**
 * One worktree per repo per session, placed outside the repo so it never pollutes it.
 * `dir` overrides the default location (multi-repo sessions group their worktrees in one folder); `start` is the commit to begin at (default: HEAD);
 * `label` sets its branch apart from another of the same session in the same git repository.
 * One that could not be made leaves nothing behind.
 */
export async function createWorktree(repo: string, id: string, dir?: string, start?: string, label?: string): Promise<Worktree> {
  const repoRoot = await repoRootOf(repo);
  const base = start ?? (await commitOf(repoRoot, "HEAD"));
  const branch = `maalem/${id}${label ? `-${label}` : ""}`;
  dir ??= path.join(path.dirname(repoRoot), ".maalem-worktrees", path.basename(repoRoot), id);
  const wt = { repoRoot, dir, branch, base };
  const taken = existsSync(dir) || (await commitOf(repoRoot, `refs/heads/${branch}`).then(() => true, () => false));
  if (taken) throw new Error(`there is already a worktree or a branch for ${branch}`);
  await git(repoRoot, ["worktree", "add", "-b", branch, dir, base]).catch(async (err) => {
    await removeWorktree(wt).catch(() => {}); // git makes the branch before the files: a full disk or a hook that refuses leaves it
    throw err;
  });
  return wt;
}

export async function removeWorktree(wt: Worktree): Promise<void> {
  await git(wt.repoRoot, ["worktree", "remove", "--force", wt.dir]).catch((err) => {
    if (existsSync(wt.dir)) throw err; // already gone (by hand, or by a removal that failed on a later repository): nothing left to remove
  });
  await git(wt.repoRoot, ["branch", "-D", wt.branch]).catch(() => {});
}

/** One diff at a time per worktree: `git add -N` takes the index lock, and a second one running at once fails (silently), hiding new files from the diff. */
const diffing = new Map<string, Promise<unknown>>();

/** Reads a worktree with its untracked files marked as new, so that `git diff` tells them; one reader at a time per worktree. */
export function withNewFiles<T>(wt: Worktree, read: () => Promise<T>): Promise<T> {
  const run = async () => {
    // Intent-to-add makes untracked files show up in `git diff`.
    // (the lock can still be held for a moment by another git command: try again before giving up on the new files)
    await git(wt.dir, ["add", "-N", "."]).catch(() => new Promise((r) => setTimeout(r, 60)).then(() => git(wt.dir, ["add", "-N", "."])).catch(() => {}));
    return read();
  };
  const next = (diffing.get(wt.dir) ?? Promise.resolve()).then(run, run);
  const tail = next.catch(() => {});
  diffing.set(wt.dir, tail);
  void tail.then(() => {
    if (diffing.get(wt.dir) === tail) diffing.delete(wt.dir);
  });
  return next;
}

/** The text of what a worktree changes since `from`, for these files only when they are named. */
export const diffSince = (dir: string, from: string, only: string[] = []): Promise<string> =>
  git(dir, ["--no-optional-locks", "-c", "core.quotePath=false", "-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", "diff", "--no-color", from, "--", ...only.map((f) => `:(top,literal)${f}`)]);

/** Everything a worktree holds that the commit its session started from did not, untracked files included (what others did and the branch took in too). */
export const diffAgainstBase = (wt: Worktree): Promise<string> => withNewFiles(wt, () => diffSince(wt.dir, wt.base));

export async function statusShort(wt: Worktree): Promise<string> {
  // read-only: without --no-optional-locks `git status` refreshes the index and can make a concurrent `add -N` fail
  return git(wt.dir, ["--no-optional-locks", "status", "--porcelain=v1", "-b"]);
}
