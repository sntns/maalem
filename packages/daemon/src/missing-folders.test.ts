import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RepoInfo } from "@maalem/protocol";
import { commitOf, createWorktree, git, repoRootOf } from "./git.js";
import { missingFolders, relocateRepo, remakeFolders, withMissing, type RelocateDeps } from "./missing-folders.js";
import type { Mount } from "./worktree-files.js";

// Real repositories, thrown away.
const root = realpathSync(mkdtempSync(path.join(tmpdir(), "maalem-missing-")));
afterAll(() => rmSync(root, { recursive: true }));
const run = (cwd: string, ...a: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@example.test", "-c", "user.name=t", ...a], { encoding: "utf8" });
let n = 0;
let home = "";
let repo = "";
const makeRepo = (dir: string, text = "# app\n") => {
  mkdirSync(dir, { recursive: true });
  run(dir, "init", "-q", "-b", "main");
  writeFileSync(path.join(dir, "README.md"), text);
  run(dir, "add", ".");
  run(dir, "commit", "-q", "-m", `init ${text}`);
  return dir;
};
beforeEach(() => {
  home = path.join(root, String(++n));
  repo = makeRepo(path.join(home, "app"));
});
const mountOf = async (id = "s1"): Promise<Mount> => ({ ...(await createWorktree(repo, id)), name: "app", repoId: "r1" });

describe("the worktrees of a session that are gone", () => {
  test("a git command in a folder that is gone names the folder, not git", async () => {
    await expect(git(path.join(home, "nowhere"), ["status"])).rejects.toThrow(`the folder ${path.join(home, "nowhere")} is not on this machine any more`);
  });
  test("tells what stands in the way of each", async () => {
    const m = await mountOf();
    expect(await missingFolders([m])).toEqual([]);
    rmSync(m.dir, { recursive: true });
    expect(await missingFolders([m])).toEqual([{ name: "app", repoId: "r1", dir: m.dir, branch: m.branch, why: "worktree" }]);
    const other = path.join(home, "other");
    run(repo, "worktree", "add", "-q", "-f", other, m.branch);
    expect(await missingFolders([m])).toMatchObject([{ why: "elsewhere", at: other }]);
    run(repo, "worktree", "remove", "--force", other);
    run(repo, "worktree", "prune");
    run(repo, "branch", "-D", m.branch);
    expect(await missingFolders([m])).toMatchObject([{ why: "branch" }]);
    rmSync(repo, { recursive: true });
    expect(await missingFolders([m])).toMatchObject([{ why: "repository", at: repo }]);
  });
  test("are made again where they were, on the branch as it was left", async () => {
    const m = await mountOf();
    writeFileSync(path.join(m.dir, "work.txt"), "done");
    run(m.dir, "add", ".");
    run(m.dir, "commit", "-q", "-m", "work");
    const head = await commitOf(m.dir, "HEAD");
    rmSync(m.dir, { recursive: true });
    expect(await remakeFolders({ id: "s1", cwd: m.dir, mounts: [m] }, home)).toEqual({ cwd: m.dir, dirs: [m.dir] });
    expect(await commitOf(m.dir, "HEAD")).toBe(head);
    expect(run(m.dir, "branch", "--show-current").trim()).toBe(m.branch);
  });
  test("go where a new session would have them when their place cannot exist here", async () => {
    const m = await mountOf();
    rmSync(m.dir, { recursive: true });
    writeFileSync(path.join(home, "file"), ""); // nothing can be made under a file, as under another machine's home
    const gone = { ...m, dir: path.join(home, "file", "x", "s1") };
    const place = await remakeFolders({ id: "s1", cwd: gone.dir, mounts: [gone] }, home);
    expect(place).toEqual({ cwd: m.dir, dirs: [m.dir] });
    expect(existsSync(path.join(m.dir, "README.md"))).toBe(true);
  });
  test("are all made or none", async () => {
    const m = await mountOf();
    rmSync(m.dir, { recursive: true });
    await expect(remakeFolders({ id: "s1", cwd: m.dir, mounts: [m, { ...m, name: "lost", dir: path.join(home, "lost"), branch: "maalem/none" }] }, home)).rejects.toThrow("lost");
    expect(existsSync(m.dir)).toBe(false);
  });
});

describe("a repository whose folder is gone", () => {
  const moves: string[] = [];
  const deps = (mounts: Mount[] = [], repos: RepoInfo[] = [{ id: "r1", name: "app", path: repo, createdAt: 1 }]): RelocateDeps => ({ repos: () => repos, rootOf: repoRootOf, mountsOf: () => mounts, move: (r, to) => void moves.push(`${r.id} ${to}`) });
  beforeEach(() => void moves.splice(0));

  test("is marked in the list the pages get", () => {
    const list = [{ id: "a", name: "a", path: repo, createdAt: 1 }, { id: "b", name: "b", path: path.join(home, "no"), createdAt: 1 }];
    expect(withMissing(list).map((r) => r.missing)).toEqual([undefined, true]);
  });
  test("goes on in its new folder, and its sessions' worktrees work again", async () => {
    const m = await mountOf();
    const to = path.join(home, "moved", "app");
    mkdirSync(path.dirname(to));
    renameSync(repo, to);
    await expect(git(m.dir, ["status"])).rejects.toThrow();
    expect(await missingFolders([m])).toMatchObject([{ why: "repository", at: repo }]); // its folder is there, and of no use
    expect(await relocateRepo("r1", to, deps([m]))).toEqual({ path: to });
    expect(moves).toEqual([`r1 ${to}`]);
    expect(await git(m.dir, ["status", "--porcelain"])).toBe("");
    expect(await missingFolders([{ ...m, repoRoot: to }])).toEqual([]);
  });
  test("is not replaced by another repository without the person's word", async () => {
    const m = await mountOf();
    const other = makeRepo(path.join(home, "x", "app"), "# something else\n");
    renameSync(repo, path.join(home, "away"));
    expect(await relocateRepo("r1", other, deps([m]))).toEqual({ path: other, unsure: true });
    expect(moves).toEqual([]);
    expect(await relocateRepo("r1", other, deps([m]), true)).toEqual({ path: other });
    expect(moves).toEqual([`r1 ${other}`]);
  });
  test("without a session to compare with, goes by the folder's name", async () => {
    const [same, not] = [makeRepo(path.join(home, "y", "app")), makeRepo(path.join(home, "y", "web"))];
    rmSync(repo, { recursive: true });
    expect(await relocateRepo("r1", not, deps())).toEqual({ path: not, unsure: true });
    expect(await relocateRepo("r1", same, deps())).toEqual({ path: same });
  });
  test("refuses what cannot be it, and fetches nothing for a repository that is still there", async () => {
    let fetched = 0;
    await expect(relocateRepo("r1", async () => (fetched++, repo), deps())).rejects.toThrow("is still there");
    expect(fetched).toBe(0);
    const known = makeRepo(path.join(home, "known"));
    rmSync(repo, { recursive: true });
    const d = deps([], [{ id: "r1", name: "app", path: repo, createdAt: 1 }, { id: "r2", name: "known", path: known, createdAt: 1 }]);
    await expect(relocateRepo("r1", known, d)).rejects.toThrow('already registered, as "known"');
    await expect(relocateRepo("r1", path.join(home, "no"), d)).rejects.toThrow("no such folder");
    mkdirSync(path.join(home, "plain"));
    await expect(relocateRepo("r1", path.join(home, "plain"), d)).rejects.toThrow("not a git repository");
    await expect(relocateRepo("zz", known, d)).rejects.toThrow("unknown repository");
  });
});
