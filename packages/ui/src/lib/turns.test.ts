import type { SessionEvent, TurnFile, TurnPart } from "@maalem/protocol";
import { describe, expect, test } from "vitest";
import { buildTranscript, type TranscriptItem } from "./transcript";
import { codeTarget, defaultTarget, offerReview, openingSentence, reviewEntry, tagsAround, turnFiles, turnNav, turnsByFile, turnsOf, unreadTurns, unseenTurns } from "./turns";

const file = (path: string, o: Partial<TurnFile> = {}): TurnFile => ({ path, status: "M", adds: 1, dels: 0, ...o });
const part = (files: TurnFile[], o: Partial<TurnPart> = {}): TurnPart => ({ mount: "app", from: "a", to: "b", files, ...o });
const changes = (seq: number, parts: TurnPart[], outside = false, ts = seq * 10): TranscriptItem => ({ kind: "changes", key: `c${seq}`, seq, ts, parts, outside });
const user = (text: string, by?: string): TranscriptItem => ({ kind: "user", key: `u${text}`, text, ...(by ? { by } : {}) });
const agent = (text: string): TranscriptItem => ({ kind: "agent", key: `a${text}`, text, ts: 0 });
const M = false;
const tool = (title: string): TranscriptItem => ({ kind: "tool", key: `t${title}`, title, toolKind: "edit", status: "completed", diffs: [], children: [], startedAt: 0 });

describe("unreadTurns", () => {
  const ev = (seq: number, kind: string, data: unknown): SessionEvent => ({ seq, ts: seq * 10, kind, data });
  const log = [
    ev(1, "user_prompt", { text: "a" }),
    ev(2, "turn_changes", { parts: [part([file("a.ts")])] }),
    ev(3, "turn_changes", { parts: [part([file("mine.ts")])], outside: true }),
    ev(4, "user_prompt", { text: "b" }),
    ev(5, "turn_changes", { parts: [part([file("x.ts", { incoming: true })])] }),
    ev(6, "user_prompt", { text: "c" }),
    ev(7, "turn_changes", { parts: [part([file("c.ts")])] }),
    ev(8, "turns_seen", { seqs: [2], by: "me", seen: true }),
    ev(9, "turn_changes", {}),
  ];
  test("counts from the log alone what the open session's review counts", () => {
    expect(unreadTurns(log, "me")).toBe(1);
    expect(unreadTurns(log, "me")).toBe(unseenTurns(turnsOf(M, buildTranscript(log)), new Set([2])).length);
  });
  test("is per person, and leaves out what came before the review began", () => {
    expect(unreadTurns(log, "other")).toBe(2);
    expect(unreadTurns(log, "other", 25)).toBe(1);
    expect(unreadTurns([], "me")).toBe(0);
  });
});

describe("turnsOf", () => {
  test("numbers the turns that answered a prompt; what changed outside a prompt has no number", () => {
    const turns = turnsOf(M, [changes(1, [part([file("a.ts")])], true), user("go"), changes(3, [part([file("b.ts")])]), user("again"), changes(5, [part([file("c.ts")])])]);
    expect(turns.map((t) => [t.seq, t.n, t.outside])).toEqual([[1, undefined, true], [3, 1, false], [5, 2, false]]);
  });

  test("a turn is to review only when it answered a prompt and wrote a file of its own", () => {
    const turns = turnsOf(M, [
      changes(1, [part([file("mine.ts")])], true),
      user("merge main"),
      changes(3, [part([file("x.ts", { incoming: true })])]),
      user("fix"),
      changes(5, [part([file("y.ts"), file("z.ts", { incoming: true })])]),
    ]);
    expect(turns.map((t) => t.reviewable)).toEqual([false, false, true]);
  });

  test("counts its own files only, unless it brought nothing but incoming ones (as the card does)", () => {
    const [own, onlyIncoming] = turnsOf(M, [
      user("a"),
      changes(2, [part([file("y.ts", { adds: 4, dels: 1 }), file("z.ts", { adds: 9, incoming: true })])]),
      user("b"),
      changes(4, [part([file("z.ts", { adds: 9, dels: 2, incoming: true })])]),
    ]);
    expect([own!.adds, own!.dels]).toEqual([4, 1]);
    expect([onlyIncoming!.adds, onlyIncoming!.dels]).toEqual([9, 2]);
  });

  test("prefixes paths with the repository when the session has several", () => {
    const parts = [part([file("a.ts")], { mount: "api" }), part([file("b.ts")], { mount: "web", more: 3 })];
    const [one] = turnsOf(true, [user("go"), changes(2, parts)]);
    expect(one!.files.map((f) => f.path)).toEqual(["api/a.ts", "web/b.ts"]);
    expect(one!.more).toBe(3);
    const [plain] = turnsOf(M, [user("go"), changes(2, [part([file("a.ts")])])]);
    expect(plain!.files[0]!.path).toBe("a.ts");
  });

  test("keeps who sent the prompt and the agent's first sentence after it", () => {
    const [t] = turnsOf(M, [user("fix it", "ada"), agent("I add a failing test first. Then the fix."), tool("Edit"), agent("Done."), changes(5, [part([file("a.ts")])])]);
    expect(t!.by).toBe("ada");
    expect(t!.opening).toBe("I add a failing test first.");
  });

  test("a turn that starts with a tool still gets the first thing the agent said", () => {
    const [t] = turnsOf(M, [user("go"), tool("Read"), agent("The timestamp is stale."), changes(4, [part([file("a.ts")])])]);
    expect(t!.opening).toBe("The timestamp is stale.");
  });

  test("no sentence when the agent said nothing, nor for what changed outside a prompt", () => {
    const turns = turnsOf(M, [user("go"), tool("Edit"), changes(3, [part([file("a.ts")])]), agent("between turns"), changes(5, [part([file("b.ts")])], true)]);
    expect(turns.map((t) => t.opening)).toEqual([undefined, undefined]);
  });

  test("the sentence belongs to the last prompt before the turn, not an earlier one", () => {
    const [, second] = turnsOf(M, [user("one"), agent("First answer."), changes(3, [part([file("a.ts")])]), user("two"), agent("Second answer."), changes(6, [part([file("b.ts")])])]);
    expect(second!.opening).toBe("Second answer.");
  });

  test("a log without turns gives none", () => {
    expect(turnsOf(M, [user("hi"), agent("Hello.")])).toEqual([]);
  });
});

describe("openingSentence", () => {
  test("stops at the end of the first sentence or line", () => {
    expect(openingSentence("Je corrige checkAlive : il comparait mal. Ensuite le test.")).toBe("Je corrige checkAlive : il comparait mal.");
    expect(openingSentence("First line\nsecond line")).toBe("First line");
    expect(openingSentence("Ça marche ! Bien.")).toBe("Ça marche !");
  });
  test("does not cut inside a file name or a number", () => {
    expect(openingSentence("I edit lib/connection.ts now")).toBe("I edit lib/connection.ts now");
    expect(openingSentence("Version 1.5 is out. Next.")).toBe("Version 1.5 is out.");
  });
  test("caps a long sentence with an ellipsis", () => {
    const s = openingSentence("a ".repeat(200));
    expect(s.length).toBeLessThanOrEqual(201);
    expect(s.endsWith("…")).toBe(true);
  });
});

describe("unseenTurns and defaultTarget", () => {
  const turns = turnsOf(M, [
    user("a"), changes(2, [part([file("a.ts")])]),
    changes(3, [part([file("me.ts")])], true),
    user("b"), changes(5, [part([file("b.ts")])]),
    user("c"), changes(7, [part([file("c.ts")])]),
  ]);

  test("lists the turns to review that are not seen yet, in order", () => {
    expect(unseenTurns(turns, new Set([5])).map((t) => t.seq)).toEqual([2, 7]);
  });
  test("turns before the cutoff count as seen", () => {
    expect(unseenTurns(turns, new Set(), 50).map((t) => t.seq)).toEqual([5, 7]);
  });
  test("opens on the first unseen turn", () => {
    expect(defaultTarget(turns, new Set([2]))).toEqual({ scope: "turn", seq: 5 });
  });
  test("everything seen: the last turn to review", () => {
    expect(defaultTarget(turns, new Set([2, 5, 7]))).toEqual({ scope: "turn", seq: 7 });
  });
  test("no turn to review: what the default branch does not have", () => {
    expect(defaultTarget([], new Set())).toEqual({ scope: "pending" });
    expect(defaultTarget(turnsOf(M, [changes(1, [part([file("a.ts")])], true)]), new Set())).toEqual({ scope: "pending" });
  });
});

describe("turnsByFile", () => {
  test("lists, for each file, the numbers of the turns that wrote it", () => {
    const turns = turnsOf(M, [
      user("a"), changes(2, [part([file("lib/conn.ts"), file("x.ts")])]),
      changes(3, [part([file("lib/conn.ts")])], true),
      user("b"), changes(5, [part([file("lib/conn.ts"), file("main.ts", { incoming: true })])]),
    ]);
    const { byFile, capped } = turnsByFile(turns);
    expect(byFile.get("lib/conn.ts")).toEqual([1, 2]);
    expect(byFile.get("x.ts")).toEqual([1]);
    expect(byFile.has("main.ts")).toBe(false);
    expect(capped).toBe(false);
  });
  test("says when a turn listed only part of its files", () => {
    const turns = turnsOf(M, [user("a"), changes(2, [part([file("a.ts")], { more: 12 })])]);
    expect(turnsByFile(turns).capped).toBe(true);
  });
});

describe("turns from a real log", () => {
  let n = 0;
  const ev = (kind: string, data: unknown): SessionEvent => ({ seq: ++n, ts: 100 + n, kind, data });
  const say = (text: string, kind = "agent_message_chunk", meta?: unknown) => ev("update", { sessionUpdate: kind, content: { text }, ...(meta ? { _meta: meta } : {}) });
  const changed = (path: string, outside = false) => ev("turn_changes", { parts: [part([file(path)])], ...(outside ? { outside: true } : {}) });

  test("in the order the daemon writes: outside entry, prompt, thought, answer, end of turn, the turn's picture", () => {
    const items = buildTranscript([
      changed("mine.ts", true),
      ev("user_prompt", { text: "fix", by: "ada" }),
      say("Let me think.", "agent_thought_chunk"),
      say("The cache is stale. I fix it."),
      ev("update", { sessionUpdate: "tool_call", toolCallId: "t1", title: "Edit" }),
      ev("turn_end", { stopReason: "end_turn" }),
      changed("cache.ts"),
      ev("user_prompt", { text: "just answer" }),
      say("Sure."),
      ev("turn_end", { stopReason: "end_turn" }),
      changed("me-again.ts", true),
      ev("user_prompt", { text: "go on" }),
      ev("turn_end", { stopReason: "end_turn" }),
      changed("next.ts"),
    ]);
    const turns = turnsOf(M, items);
    expect(turns.map((t) => [t.n, t.outside, t.by, t.opening])).toEqual([
      [undefined, true, undefined, undefined],
      [1, false, "ada", "The cache is stale."],
      [undefined, true, undefined, undefined],
      [2, false, undefined, undefined], // the prompt before it changed nothing; its answer is not this turn's
    ]);
  });
});

describe("what the reviewer found", () => {
  test("the opening skips markdown marks and lines that are only markup", () => {
    expect(openingSentence("# Plan\nI start with the test.")).toBe("I start with the test.");
    expect(openingSentence("**Plan:** fix the cache. Then test.")).toBe("Plan: fix the cache.");
    expect(openingSentence("- first, the test. Then")).toBe("first, the test.");
    expect(openingSentence("```ts\nconst a = 1;\n```\nDone.")).toBe("Done.");
  });
  test("a sentence may end inside quotes or brackets", () => {
    expect(openingSentence("He said \"stop.\" Then left.")).toBe("He said \"stop.\"");
    expect(openingSentence("Fixed (finally.) Next.")).toBe("Fixed (finally.)");
  });
  test("the cap does not split a character", () => {
    const s = openingSentence("😀".repeat(300));
    expect(s.endsWith("😀…")).toBe(true);
  });
  test("the cutoff time itself counts as not seen", () => {
    const turns = turnsOf(M, [user("a"), changes(2, [part([file("a.ts")])], false, 50)]);
    expect(unseenTurns(turns, new Set(), 50).map((t) => t.seq)).toEqual([2]);
  });
  test("turnsByFile keys match the prefixed paths", () => {
    const turns = turnsOf(true, [user("a"), changes(2, [part([file("a.ts")], { mount: "api" })])]);
    expect([...turnsByFile(turns).byFile.keys()]).toEqual(["api/a.ts"]);
  });
  test("files left out count only when the turn has files of its own (as its card shows)", () => {
    expect(turnFiles([part([file("z.ts", { incoming: true })], { more: 5 })], false).more).toBe(0);
    expect(turnFiles([part([file("a.ts")], { more: 5 })], false).more).toBe(5);
  });
  test("an older entry missing fields reads as zero, not NaN", () => {
    const old = [{ mount: "app", from: "a", to: "b", files: [{ path: "a.ts", status: "M" }] }] as unknown as TurnPart[];
    expect(turnFiles(old, false)).toMatchObject({ adds: 0, dels: 0 });
    expect(turnFiles([{ mount: "app", from: "a", to: "b" }] as unknown as TurnPart[], false).files).toEqual([]);
  });
});

describe("turnNav", () => {
  // turns 1 (seq 2), 2 (seq 5), 3 (seq 7), and a change outside a prompt at seq 6
  const turns = turnsOf(M, [
    user("a"), changes(2, [part([file("a.ts")])]),
    user("b"), changes(5, [part([file("b.ts")])]),
    changes(6, [part([file("me.ts")])], true),
    user("c"), changes(7, [part([file("c.ts")])]),
  ]);

  test("where a turn stands among the numbered ones, and its neighbours", () => {
    const nav = turnNav(turns, 5, new Set());
    expect([nav.current?.n, nav.index, nav.total, nav.prev, nav.next]).toEqual([2, 1, 3, 2, 7]);
    expect(turnNav(turns, 2, new Set()).prev).toBeUndefined();
    expect(turnNav(turns, 7, new Set()).next).toBeUndefined();
  });
  test("a change outside a prompt sits between the turns around it, without a number", () => {
    const nav = turnNav(turns, 6, new Set());
    expect([nav.current?.outside, nav.index, nav.prev, nav.next]).toEqual([true, -1, 5, 7]);
  });
  test("the next turn to read after this one, else the first one before it, never this one", () => {
    expect(turnNav(turns, 2, new Set([5, 7])).nextUnread).toBe(5);
    expect(turnNav(turns, 7, new Set([2, 7])).nextUnread).toBe(2);
    expect(turnNav(turns, 7, new Set([7])).nextUnread).toBeUndefined();
  });
});

describe("reviewEntry", () => {
  test("turns to read: the pastille, whatever the session's totals", () => {
    expect(reviewEntry({ unread: 3, reviewer: false, adds: 41, dels: 12 })).toEqual({ kind: "unread", count: 3 });
  });
  test("nothing to read: the session's totals, quietly", () => {
    expect(reviewEntry({ unread: 0, reviewer: false, adds: 41, dels: 12 })).toEqual({ kind: "changes", adds: 41, dels: 12 });
  });
  test("a reviewer agent's session has no turns to read: its totals only", () => {
    expect(reviewEntry({ unread: 2, reviewer: true, adds: 1, dels: 0 })).toEqual({ kind: "changes", adds: 1, dels: 0 });
  });
});

describe("offerReview", () => {
  // the agent handed back with a new turn, on screen, nothing in the way
  const ok = { liveTurn: 9, offeredUpTo: 4, state: "idle", queued: 0, inboxPending: 0, reviewer: false, byOther: false, enabled: true, liveToRead: true, mobile: false, onScreen: true, paneFree: true, typing: false, visible: true };

  test("the agent handed back with a turn to read: open", () => {
    expect(offerReview(ok)).toBe("open");
  });
  test("nothing new since the last offer, or the agent goes on (working, queue, inbox): nothing yet", () => {
    expect(offerReview({ ...ok, liveTurn: 4 })).toBe("none");
    expect(offerReview({ ...ok, state: "working" })).toBe("none");
    expect(offerReview({ ...ok, queued: 1 })).toBe("none");
    expect(offerReview({ ...ok, inboxPending: 1 })).toBe("none");
  });
  test("away from the window: wait for the person to come back", () => {
    expect(offerReview({ ...ok, visible: false })).toBe("wait");
  });
  test("in the way (the pane shows something else, another page or session, a phone): only the pastille, never later", () => {
    for (const o of [{ paneFree: false }, { onScreen: false }, { mobile: true }]) expect(offerReview({ ...ok, ...o })).toBe("skip");
  });
  test("writing to the agent: wait until it is sent or emptied", () => {
    expect(offerReview({ ...ok, typing: true })).toBe("wait");
  });
  test("not for a failed turn, a reviewer's session, someone else's prompt, turned off, or nothing left to read", () => {
    for (const o of [{ state: "failed" }, { reviewer: true }, { byOther: true }, { enabled: false }, { liveToRead: false }]) expect(offerReview({ ...ok, ...o })).toBe("skip");
  });
  test("in the way and away at once: skipped, not kept for later", () => {
    expect(offerReview({ ...ok, paneFree: false, visible: false })).toBe("skip");
  });
});

describe("tagsAround", () => {
  test("all of them when they fit", () => {
    expect(tagsAround([2, 4, 5], 4)).toEqual({ shown: [2, 4, 5], hidden: 0 });
  });
  test("too many: the ones around the turn shown, and how many are left out", () => {
    expect(tagsAround([1, 2, 3, 4, 5, 6, 7, 8, 9], 5, 5)).toEqual({ shown: [3, 4, 5, 6, 7], hidden: 4 });
    expect(tagsAround([1, 2, 3, 4, 5, 6, 7, 8, 9], 9, 5)).toEqual({ shown: [5, 6, 7, 8, 9], hidden: 4 });
    expect(tagsAround([1, 2, 3, 4, 5, 6, 7, 8, 9], undefined, 5)).toEqual({ shown: [5, 6, 7, 8, 9], hidden: 4 });
    // the turn shown did not write this file: the ones nearest to it
    expect(tagsAround([1, 2, 3, 10, 11, 12, 20, 21, 22], 11, 5)).toEqual({ shown: [3, 10, 11, 12, 20], hidden: 4 });
    expect(tagsAround([1, 2, 3, 10, 11, 12, 20, 21, 22], 13, 5)).toEqual({ shown: [10, 11, 12, 20, 21], hidden: 4 });
  });
});

describe("codeTarget", () => {
  const T = (seq: number) => ({ scope: "turn", seq });
  test("goes to the first turn to read, unless it was left on one of them", () => {
    expect(codeTarget({ unread: [4, 7], reviewer: false })).toBe("unread");
    expect(codeTarget({ unread: [4, 7], reviewer: false, left: T(2) })).toBe("unread");
    expect(codeTarget({ unread: [4, 7], reviewer: false, left: { scope: "main" } })).toBe("unread");
    expect(codeTarget({ unread: [4, 7], reviewer: false, left: T(7) })).toBe("keep");
  });
  test("with nothing to read, where it was left, else what main does not have; a reviewer's session has nothing to read", () => {
    expect(codeTarget({ unread: [], reviewer: false, left: T(2) })).toBe("keep");
    expect(codeTarget({ unread: [], reviewer: false })).toBe("changes");
    expect(codeTarget({ unread: [4], reviewer: true })).toBe("changes");
  });
});
