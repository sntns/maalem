import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SessionEvent } from "@maalem/protocol";
import { git } from "./git.js";
import { foldersNamed, outsideNow, outsideWork, toldFolders, turnTools, type OutsideSession } from "./outside-work.js";

let seq = 0;
const ev = (kind: string, data: object, ts = Date.now()): SessionEvent => ({ seq: ++seq, ts, kind, data });
const ran = (command: string) => ev("update", { sessionUpdate: "tool_call", toolCallId: `t${seq}`, kind: "execute", rawInput: { command } });
const wrote = (file: string) => ev("update", { sessionUpdate: "tool_call", toolCallId: `t${seq}`, kind: "edit", rawInput: { file_path: file }, locations: [{ path: file }] });

describe("what a turn names", () => {
  test("only the turn that just ended, reads left out", () => {
    const read = ev("update", { sessionUpdate: "tool_call", toolCallId: "r", kind: "read", locations: [{ path: "/w/read.ts" }] });
    const events = [ev("user_prompt", { text: "a" }, 1), ran("ls /old"), ev("turn_end", {}), ev("user_prompt", { text: "b" }, 5000), ran("ls /new"), wrote("/w/a.ts"), read, ev("turn_end", {})];
    expect(turnTools(events)).toEqual({ since: 5000, commands: ["ls /new"], edited: ["/w/a.ts"] });
  });
  const main = "/home/u/dev/app", mine = "/home/u/dev/.trees/s1", side = "/home/u/dev/.trees/side", nested = `${main}/.claude/worktrees/x`, tmp = "/private/tmp/app-x";
  const named = (command: string) => [...foldersNamed({ commands: [command], edited: [] }, [main, mine, side, nested, tmp], mine, "/home/u")];
  test("a folder however it is written, and not one whose name only starts the same", () => {
    expect(named(`cd ${side} && ls`)).toEqual([side]);
    expect(named(`git -C "${side}" commit -m x`)).toEqual([side]);
    expect(named("cat ~/dev/.trees/side/a.ts")).toEqual([side]);
    expect(named("cd ../side; ls")).toEqual([side]);
    expect(named("ls /tmp/app-x")).toEqual([tmp]);
    expect(named(`ls ${side}-2 ${side}.bak`)).toEqual([]);
    expect(named("echo side")).toEqual([]);
  });
  test("the most precise folder: a worktree inside the main checkout is not the main checkout", () => {
    expect(named(`cd ${nested}/src`)).toEqual([nested]);
    expect(new Set(named(`cp ${nested}/a ${main}/a`))).toEqual(new Set([nested, main]));
    expect([...foldersNamed({ commands: [], edited: [`${nested}/a.ts`] }, [main, nested], mine)]).toEqual([nested]);
  });
});

describe("work outside the session's folders", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "maalem-outside-")));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const who = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test" };
  const main = path.join(root, "app"), mine = path.join(root, "mine"), side = path.join(root, "side"), other = path.join(root, "other");
  const session = (...tools: SessionEvent[]): OutsideSession => ({ cwd: mine, mounts: [{ name: "app", dir: mine, repoRoot: main }], events: [ev("user_prompt", { text: "go" }, Date.now() - 10_000), ...tools, ev("turn_end", {})] });
  beforeAll(async () => {
    await git(root, ["init", "-q", "-b", "main", main]);
    writeFileSync(path.join(main, "a.txt"), "one\n");
    await git(main, ["add", "-A"]);
    await git(main, ["commit", "-qm", "init"], who);
    for (const [dir, b] of [[mine, "maalem/s"], [side, "feat/side"], [other, "maalem/o"]] as const) await git(main, ["worktree", "add", "-q", "-b", b, dir]);
  });

  test("tells a folder the agent wrote in, committed or not, without touching it", async () => {
    writeFileSync(path.join(side, "new.txt"), "x\n");
    appendFileSync(path.join(side, "a.txt"), "two\n");
    const index = path.join((await git(side, ["rev-parse", "--absolute-git-dir"])).trim(), "index");
    const was = readFileSync(index), at = statSync(index).mtimeMs;
    expect(await outsideWork(session(ran(`cd ${side} && echo two >> a.txt`)), [mine])).toEqual([{ dir: side, name: "side", mount: "app", branch: "feat/side", files: 2 }]);
    expect(readFileSync(index).equals(was) && statSync(index).mtimeMs === at).toBe(true);
    await git(side, ["add", "-A"]);
    await git(side, ["commit", "-qm", "side"], who);
    expect(await outsideWork(session(ran(`git -C ${side} commit -m side`)), [mine])).toMatchObject([{ dir: side, files: 2 }]);
  });

  test("not a folder it only looked at, one it never named, its own, or another session's", async () => {
    expect(await outsideWork(session(ran("ls")), [mine])).toEqual([]);
    writeFileSync(path.join(mine, "m.txt"), "m\n");
    expect(await outsideWork(session(ran(`cd ${mine} && ls`), wrote(path.join(mine, "m.txt"))), [mine])).toEqual([]);
    writeFileSync(path.join(other, "o.txt"), "o\n");
    expect(await outsideWork(session(ran(`cat ${other}/o.txt`)), [mine, other])).toEqual([]);
    // what was left there long ago is not this turn's
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(path.join(other, "o.txt"), old, old);
    const s = session(ran(`cat ${other}/o.txt`));
    const later = { ...s, events: s.events.map((e) => ({ ...e, ts: e.ts + 60_000 })) };
    expect(await outsideWork(later, [mine])).toEqual([]);
  });

  test("told once, followed until it lands", async () => {
    const told = [ev("outside_work", { dir: side, name: "side", mount: "app", files: 1 })];
    const s = session(ran(`cd ${side}`));
    expect(await outsideWork({ ...s, events: [...told, ...s.events] }, [mine])).toEqual([]);
    expect(await outsideNow(told, [mine])).toMatchObject([{ dir: side, branch: "feat/side", files: 2 }]);
    expect(await outsideNow(told, [mine, side])).toEqual([]); // a session took it over
    await git(main, ["merge", "-q", "--squash", "feat/side"], who);
    await git(main, ["commit", "-qm", "squashed"], who);
    expect(await outsideNow(told, [mine])).toEqual([]);
    appendFileSync(path.join(main, "a.txt"), "changed again\n");
    await git(main, ["commit", "-qam", "more"], who);
    expect(await outsideNow(told, [mine])).toEqual([]);
    expect(await outsideNow([ev("outside_work", { dir: path.join(root, "gone"), name: "gone", mount: "app", files: 1 })], [])).toEqual([]);
  });

  test("the last folders told are kept, one told again among them", () => {
    const at = (n: number) => ev("outside_work", { dir: `/f${n}`, name: `f${n}`, mount: "app", files: 1 });
    expect(toldFolders([1, 2, 3, 4, 5, 6, 1].map(at)).map((f) => f.dir)).toEqual(["/f3", "/f4", "/f5", "/f6", "/f1"]);
  });

  test("a folder is its own whatever link leads to it", async () => {
    const link = path.join(root, "link");
    symlinkSync(root, link);
    const s = session(ran(`cd ${mine} && touch m.txt`));
    const own = path.join(link, "mine");
    expect(await outsideWork({ ...s, cwd: own, mounts: [{ name: "app", dir: own, repoRoot: main }] }, [own])).toEqual([]);
    expect(await outsideWork(session(ran(`touch ${other}/o.txt`)), [path.join(link, "other")])).toEqual([]);
  });

  test("a merge made here and not pushed yet is not work left in the main checkout", async () => {
    await git(root, ["clone", "-q", "--bare", main, path.join(root, "origin.git")]);
    await git(main, ["remote", "add", "origin", path.join(root, "origin.git")]);
    await git(main, ["fetch", "-q", "origin"]);
    writeFileSync(path.join(main, "landed.txt"), "x\n");
    await git(main, ["add", "-A"]);
    await git(main, ["commit", "-qm", "landed"], who);
    expect(await outsideWork(session(ran(`git -C ${main} log`)), [mine])).toEqual([]);
    writeFileSync(path.join(main, "loose.txt"), "x\n");
    expect(await outsideWork(session(ran(`echo x > ${main}/loose.txt`)), [mine])).toMatchObject([{ dir: main, files: 1 }]);
  });

  test("runs no program the repository names, a signature's included", async () => {
    const ranIt = path.join(root, "ran"), program = path.join(root, "gpg.sh");
    writeFileSync(program, `#!/bin/sh\necho ran > "${ranIt}"\n`);
    chmodSync(program, 0o755);
    const tree = (await git(side, ["rev-parse", "HEAD^{tree}"])).trim();
    const file = path.join(root, "signed");
    writeFileSync(file, `tree ${tree}\nauthor t <t@example.test> 1 +0000\ncommitter t <t@example.test> 1 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\nsigned\n`);
    const signed = (await git(side, ["hash-object", "-t", "commit", "-w", file])).trim();
    await git(side, ["reset", "-q", "--hard", signed]);
    await git(side, ["config", "log.showSignature", "true"]);
    await git(side, ["config", "gpg.program", program]);
    writeFileSync(path.join(side, "again.txt"), "x\n");
    expect(await outsideWork(session(ran(`touch ${side}/again.txt`)), [mine])).toMatchObject([{ dir: side }]);
    expect(existsSync(ranIt)).toBe(false);
  });
});
