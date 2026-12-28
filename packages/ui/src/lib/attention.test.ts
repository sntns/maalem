import type { HandoffInfo, SessionSummary } from "@maalem/protocol";
import { describe, expect, it, test } from "vitest";
import { TONE_CLASS, attentionItems, elsewhereItems, heldBesides, paletteSections, quickAnswers, railSessions, sessionSaid, sessionTone, stateTone, workspaceCounts, ATTENTION_LABEL } from "./attention";

const sess = (o: Partial<SessionSummary> & { id: string }): SessionSummary => ({ title: o.id, state: "idle", agent: "a", mounts: [], cwd: "", createdAt: 1, pendingApprovals: 0, queued: 0, inboxPending: 0, lastSeq: 0, resumable: false, ...o });
const ho = (o: Partial<HandoffInfo>): HandoffInfo => ({ id: "h", taskId: "t", kind: "message", from: "s1", text: "", summary: "", status: "pending", createdAt: 5, ...o });
const base = { handoffs: [] as HandoffInfo[], lastTurnEnd: {} as Record<string, number>, seenAt: {} as Record<string, number>, lastVisit: 100 };

describe("attentionItems", () => {
  test("nothing waits on the human when sessions are working or seen", () => {
    expect(attentionItems({ ...base, sessions: [sess({ id: "a", state: "working" }), sess({ id: "b" })], lastTurnEnd: { b: 50 } })).toEqual([]);
  });
  test("an approval, an error, a handoff and an unseen end of turn, most urgent first", () => {
    const items = attentionItems({
      ...base,
      sessions: [sess({ id: "done" }), sess({ id: "ho" }), sess({ id: "err", state: "failed" }), sess({ id: "ap", state: "waiting-approval", pendingApprovals: 2 })],
      handoffs: [ho({ from: "ho" })],
      lastTurnEnd: { done: 200 },
    });
    expect(items.map((i) => [i.sessionId, i.kind])).toEqual([["ap", "approval"], ["err", "error"], ["ho", "handoff"], ["done", "done"]]);
    expect(items[0]!.count).toBe(2);
  });
  test("one item per session, the most urgent reason wins", () => {
    const items = attentionItems({ ...base, sessions: [sess({ id: "a", state: "waiting-approval", pendingApprovals: 1 })], handoffs: [ho({ from: "a" })], lastTurnEnd: { a: 300 } });
    expect(items).toHaveLength(1);
    expect(items[0]!.kind).toBe("approval");
  });
  test("what is held is never lost behind a closed session or a more urgent reason", () => {
    const sessions = [sess({ id: "gone", state: "closed" }), sess({ id: "asks", state: "waiting-approval", pendingApprovals: 1 }), sess({ id: "plain" })];
    const handoffs = [ho({ id: "1", from: "gone" }), ho({ id: "2", from: "asks" }), ho({ id: "3", from: "plain" }), ho({ id: "4", from: "gone", status: "approved" })];
    expect(heldBesides(handoffs, attentionItems({ ...base, sessions, handoffs })).map((h) => h.id)).toEqual(["1", "2"]);
  });
  test("looking at a session clears 'done'; a later turn brings it back", () => {
    const s = [sess({ id: "a" })];
    expect(attentionItems({ ...base, sessions: s, lastTurnEnd: { a: 200 }, seenAt: { a: 250 } })).toEqual([]);
    expect(attentionItems({ ...base, sessions: s, lastTurnEnd: { a: 300 }, seenAt: { a: 250 } })).toHaveLength(1);
  });
  test("a session never looked at falls back to the last visit of the window", () => {
    const s = [sess({ id: "a" })];
    expect(attentionItems({ ...base, sessions: s, lastTurnEnd: { a: 99 } })).toEqual([]);
    expect(attentionItems({ ...base, sessions: s, lastTurnEnd: { a: 101 } })).toHaveLength(1);
  });
  test("a message from another machine waits under the session it is for, once", () => {
    const sessions = [sess({ id: "a" }), sess({ id: "busy", state: "waiting-approval", pendingApprovals: 1 })];
    const handoffs = [ho({ id: "1", from: "x@laptop", to: "a" }), ho({ id: "2", from: "x@laptop", to: "busy" })];
    const items = attentionItems({ ...base, sessions, handoffs });
    expect(items.map((i) => [i.sessionId, i.kind])).toEqual([["busy", "approval"], ["a", "handoff"]]);
    expect(heldBesides(handoffs, items).map((h) => h.id)).toEqual(["2"]);
  });
  test("an agent that goes on by itself is not done: nothing is announced until it is", () => {
    const wait = { id: "b1", kind: "monitor" as const, label: "CI", returns: true };
    const at = (o: Partial<SessionSummary>) => attentionItems({ ...base, sessions: [sess({ id: "a", ...o })], lastTurnEnd: { a: 300 } }).map((i) => i.kind);
    expect(at({ background: [wait] })).toEqual([]);
    expect(at({ ownTurn: true })).toEqual([]);
    expect(at({ background: [{ ...wait, returns: false }] })).toEqual(["done"]);
    expect(at({ state: "suspended", background: [wait] })).toEqual(["done"]); // its process is gone, and what it waited for with it
    expect(at({ ownTurn: true, pendingApprovals: 1 })).toEqual(["approval"]);
    expect([sessionTone(sess({ id: "a", background: [wait] })), sessionTone(sess({ id: "a", ownTurn: true }))]).toEqual(["working", "working"]);
    expect(sessionSaid(sess({ id: "a", background: [wait] }))).toBe("Attend : CI");
  });
  test("decided handoffs and closed sessions do not count", () => {
    expect(attentionItems({ ...base, sessions: [sess({ id: "a" }), sess({ id: "c", state: "closed", pendingApprovals: 1 })], handoffs: [ho({ from: "a", status: "approved" })] })).toEqual([]);
  });
});

describe("sessionTone", () => {
  const item = (kind: "approval" | "error" | "handoff" | "done") => ({ sessionId: "a", kind, title: "a", count: 1, since: 0 });
  test("what it waits on wins over what it does", () => {
    expect(sessionTone(sess({ id: "a", state: "waiting-approval" }))).toBe("waiting");
    expect(sessionTone(sess({ id: "a", state: "working", pendingApprovals: 1 }))).toBe("waiting");
    expect(sessionTone(sess({ id: "a", state: "working" }), item("handoff"))).toBe("waiting");
    expect(sessionTone(sess({ id: "a", state: "failed" }))).toBe("error");
  });
  test("working, done but not seen, or nothing to say", () => {
    expect(sessionTone(sess({ id: "a", state: "working" }))).toBe("working");
    expect(sessionTone(sess({ id: "a", state: "starting" }))).toBe("working");
    expect(sessionTone(sess({ id: "a" }), item("done"))).toBe("done");
    for (const state of ["idle", "suspended", "closed"] as const) expect(sessionTone(sess({ id: "a", state }))).toBe("idle");
  });
});

describe("sessionTone and the attention item", () => {
  const item = (kind: "approval" | "error" | "handoff" | "done") => ({ sessionId: "a", kind, title: "a", count: 1, since: 0 });
  test("an unseen end of turn is green only once the agent has stopped", () => {
    expect(sessionTone(sess({ id: "a", state: "idle" }), item("done"))).toBe("done");
    expect(sessionTone(sess({ id: "a", state: "working" }), item("done"))).toBe("working");
  });
  test("an error item is red whatever the state says", () => {
    expect(sessionTone(sess({ id: "a", state: "idle" }), item("error"))).toBe("error");
  });
});

describe("TONE_CLASS", () => {
  test("blue working, amber waiting, green done, red error, grey idle", () => {
    expect(TONE_CLASS.working.dot).toContain("sky");
    expect(TONE_CLASS.waiting.dot).toContain("amber");
    expect(TONE_CLASS.done.dot).toContain("emerald");
    expect(TONE_CLASS.error.dot).toContain("red");
    expect(TONE_CLASS.idle.dot).toContain("muted");
  });
});

describe("stateTone", () => {
  test("the state alone gives the badge the colours of the left column", () => {
    expect(stateTone({ state: "working" })).toBe("working");
    expect(stateTone({ state: "starting" })).toBe("working");
    expect(stateTone({ state: "waiting-approval" })).toBe("waiting");
    expect(stateTone({ state: "failed" })).toBe("error");
    for (const state of ["idle", "suspended", "closed"] as const) expect(stateTone({ state })).toBe("idle");
  });
});

describe("workspaceCounts", () => {
  test("what waits on the person apart from the turns that merely ended, and the sessions one can see", () => {
    const sessions = [sess({ id: "a" }), sess({ id: "b" }), sess({ id: "rev", reviewOf: "b" }), sess({ id: "gone", state: "closed" })];
    expect(workspaceCounts(sessions, [{ kind: "approval" }, { kind: "handoff" }, { kind: "done" }])).toEqual({ waiting: 2, done: 1, sessions: 2 });
    expect(workspaceCounts([], [])).toEqual({ waiting: 0, done: 0, sessions: 0 });
  });
});

describe("railSessions", () => {
  test("one line per open session, reviewers left out, in the list's order", () => {
    const sessions = [sess({ id: "b" }), sess({ id: "rev", reviewOf: "b" }), sess({ id: "gone", state: "closed" }), sess({ id: "a", state: "working" })];
    expect(railSessions(sessions).map((s) => s.id)).toEqual(["b", "a"]);
  });
  test("the open session is kept even when it is closed, so the column always shows where one is", () => {
    const sessions = [sess({ id: "b" }), sess({ id: "gone", state: "closed" })];
    expect(railSessions(sessions, "gone").map((s) => s.id)).toEqual(["b", "gone"]);
  });
});

describe("paletteSections", () => {
  const sessions = [sess({ id: "new", title: "Échap ferme la Review" }), sess({ id: "run", state: "working", title: "Relais" }), sess({ id: "ap", title: "QEMU" }), sess({ id: "err", state: "failed", title: "Toasts" }), sess({ id: "gone", state: "closed", title: "Vieille" })];
  const items = attentionItems({ ...base, sessions: [{ ...sessions[2]!, pendingApprovals: 1 }, sessions[3]!] });
  const shape = (q?: string) => paletteSections(sessions, items, q).map((x) => [x.key, x.sessions.map((s) => s.id)]);
  test("waiting on the person first, in the inbox's order, then at work, then the rest; closed left out", () => {
    expect(shape()).toEqual([["attention", ["ap", "err"]], ["running", ["run"]], ["others", ["new"]]]);
  });
  test("the query filters titles, without case or accents, and empty sections go", () => {
    expect(shape("  echap ")).toEqual([["others", ["new"]]]);
    expect(shape("qe")).toEqual([["attention", ["ap"]]]);
    expect(shape("nothing")).toEqual([]);
  });
  test("sub-sessions come right under their parent within a section, indented", () => {
    const list = [
      { ...sessions[0]!, id: "p", state: "idle" },
      { ...sessions[0]!, id: "o", state: "idle" },
      { ...sessions[0]!, id: "c", state: "idle", parentId: "p" },
    ] as typeof sessions;
    const [others] = paletteSections(list, [], "");
    expect(others!.sessions.map((x) => x.id)).toEqual(["p", "c", "o"]);
    expect(others!.depths).toEqual([0, 1, 0]);
  });
});

describe("elsewhereItems", () => {
  const item = (sessionId: string, kind: "approval" | "done", workspaceId: string, since = 0) => ({ sessionId, kind, title: sessionId, count: 1, since, workspaceId });
  const places = [{ daemon: "mac", name: "Mac", workspaces: [{ id: "a", name: "Alpha" }] }, { daemon: "srv", name: "Server", workspaces: [] }];

  it("merges the daemons, most urgent first, and says where each thing is", () => {
    const all = elsewhereItems([{ daemon: "mac", items: [item("d", "done", "a")] }, { daemon: "srv", items: [item("p", "approval", "z")] }], places, { daemon: "mac", workspaceId: "other" });
    expect(all.map((i) => [i.sessionId, i.place])).toEqual([["p", "Server"], ["d", "Mac · Alpha"]]);
  });
  it("leaves out the workspace on screen, which has its own list", () => {
    expect(elsewhereItems([{ daemon: "mac", items: [item("d", "done", "a"), item("e", "done", "b")] }], places, { daemon: "mac", workspaceId: "a" }).map((i) => i.sessionId)).toEqual(["e"]);
  });
});

describe("quickAnswers", () => {
  it("offers allow once and reject once, never an 'always'", () => {
    const ask = { id: "1", title: "rm", options: [{ optionId: "all", kind: "allow_always", name: "Always" }, { optionId: "y", kind: "allow_once", name: "Yes" }, { optionId: "n", kind: "reject_once", name: "No" }] };
    expect(quickAnswers(ask)).toEqual({ allow: "y", reject: "n" });
    expect(quickAnswers({ ...ask, options: [ask.options[0]!] })).toEqual({});
    expect(quickAnswers(undefined)).toEqual({});
  });
});

describe("what is said of a session on a line of a menu", () => {
  test("what it waits on, else its state", () => {
    const s = { id: "a", title: "A", state: "working" } as unknown as SessionSummary;
    expect(sessionSaid(s)).toBe("travaille");
    expect(sessionSaid(s, { sessionId: "a", kind: "approval", title: "A", count: 1, since: 0 })).toBe(ATTENTION_LABEL.approval);
  });
});
