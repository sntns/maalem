import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { git } from "./git.js";
import { WorktreeFiles, type Mount } from "./worktree-files.js";

const mount = (name: string, dir: string): Mount => ({ name, repoId: name, dir, repoRoot: `/repos/${name}`, branch: "b", base: "x" });

describe("WorktreeFiles paths", () => {
  const one = new WorktreeFiles([mount("app", "/s/app")], "/s/app");
  const many = new WorktreeFiles([mount("back", "/s/x/back"), mount("front", "/s/x/front")], "/s/x");

  test("the agent may touch its worktrees and nothing else", () => {
    expect(one.scoped("src/a.ts")).toBe("/s/app/src/a.ts");
    expect(one.scoped("/s/app/b")).toBe("/s/app/b");
    expect(() => one.scoped("../other/x")).toThrow("outside worktree");
    expect(() => one.scoped("/s/app-evil/x")).toThrow("outside worktree"); // a prefix is not a parent
    expect(many.scoped("front/x.ts")).toBe("/s/x/front/x.ts");
    expect(() => many.scoped("x.ts")).toThrow("outside worktree"); // the folder above the worktrees
  });
  test("a single repository has plain paths", () => {
    expect(one.locate("src/a.ts")).toMatchObject({ abs: "/s/app/src/a.ts" });
    expect(() => one.locate("../x")).toThrow("outside worktree");
  });
  test("several repositories are addressed as <repo>/<path>", () => {
    expect(many.locate("back/src/a.ts")).toMatchObject({ mount: { name: "back" }, abs: "/s/x/back/src/a.ts" });
    expect(() => many.locate("nope/a")).toThrow("unknown repository");
    expect(() => many.locate("back")).toThrow("unknown repository");
    expect(() => many.locate("back/../../etc/passwd")).toThrow("outside worktree");
  });
});

describe("what a session changed", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "maalem-worktree-")));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const who = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test" };
  const write = (dir: string, file: string, text: string) => writeFileSync(path.join(dir, file), text);
  const commit = async (dir: string, message: string) => {
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-qm", message], who);
  };
  /** A repository on `main`, and a session's worktree on its own branch. */
  async function session(name: string) {
    const main = path.join(root, name), dir = path.join(root, `${name}-session`);
    await git(root, ["init", "-q", "-b", "main", main]);
    write(main, "a.txt", "one\n");
    write(main, "old.txt", "old\n");
    await commit(main, "init");
    await git(main, ["worktree", "add", "-q", "-b", "maalem/x", dir]);
    const base = (await git(main, ["rev-parse", "HEAD"])).trim();
    const files = new WorktreeFiles([{ name, repoId: name, dir, repoRoot: main, branch: "maalem/x", base }], dir);
    const said = async () => ({ diff: [...(await files.diff())[0]!.diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), changed: (await files.list()).changed });
    return { main, dir, files, said };
  }

  test("counts what was committed, what was not, and new files", async () => {
    const { dir, said } = await session("open");
    write(dir, "a.txt", "two\n");
    await commit(dir, "work");
    write(dir, "old.txt", "new\n");
    write(dir, "fresh.txt", "x\n");
    expect(await said()).toEqual({ diff: ["a.txt", "fresh.txt", "old.txt"], changed: { "a.txt": "M", "fresh.txt": "A", "old.txt": "M" } });
  });

  test("starts again from zero once the default branch has it, and keeps the whole for who asks", async () => {
    const { main, dir, files, said } = await session("merged");
    write(dir, "a.txt", "two\n");
    await commit(dir, "work");
    await git(main, ["merge", "-q", "--no-ff", "-m", "merge", "maalem/x"], who);
    expect(await said()).toEqual({ diff: [], changed: {} });
    expect((await files.diff("all"))[0]!.diff).toContain("a/a.txt");
    write(dir, "old.txt", "more\n");
    expect(await said()).toEqual({ diff: ["old.txt"], changed: { "old.txt": "M" } });
  });

  test("a squash merge counts too", async () => {
    const { main, dir, said } = await session("squashed");
    write(dir, "a.txt", "two\n");
    write(dir, "fresh.txt", "x\n");
    await commit(dir, "work");
    await git(main, ["merge", "-q", "--squash", "maalem/x"], who);
    await commit(main, "squashed");
    expect(await said()).toEqual({ diff: [], changed: {} });
    // somebody then changes the same file again: what the session did still landed
    write(main, "a.txt", "three\n");
    await commit(main, "more");
    expect(await said()).toEqual({ diff: [], changed: {} });
    write(dir, "a.txt", "mine\n");
    expect(await said()).toEqual({ diff: ["a.txt"], changed: { "a.txt": "M" } });
  });

  test("what others did, brought in from the default branch, is not the session's", async () => {
    const { main, dir, said } = await session("others");
    write(main, "theirs.txt", "x\n");
    write(main, "old.txt", "theirs\n");
    await commit(main, "somebody else");
    write(dir, "a.txt", "two\n");
    await commit(dir, "work");
    await git(dir, ["merge", "-q", "-m", "main", "main"], who);
    expect(await said()).toEqual({ diff: ["a.txt"], changed: { "a.txt": "M" } });
  });
});
