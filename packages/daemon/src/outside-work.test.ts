import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SessionEvent } from "@maalem/protocol";
import { git } from "./git.js";
import { foldersNamed, outsideNow, outsideWork, turnTools, type OutsideSession } from "./outside-work.js";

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
  const session = (...tools: SessionEvent[]): OutsideSession => ({ cwd: mine, mounts: [{ name: "app", dir: mine, repoRoot: main }], events: [ev("user_prompt", { text: "go" }), ...tools, ev("turn_end", {})] });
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
    expect(await outsideNow([ev("outside_work", { dir: path.join(root, "gone"), name: "gone", mount: "app", files: 1 })], [])).toEqual([]);
  });
});
