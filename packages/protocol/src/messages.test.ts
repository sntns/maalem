import { describe, expect, test } from "bun:test";
import { decideDelivery, foldThread, MAX_AUTO_PER_TURN, MAX_PEER_HOPS, sentThisTurn, stricterMode, turnHop } from "./messages.js";

const ev = (kind: string, data: unknown, ts = 1) => ({ kind, ts, data });
const person = (text = "go") => ev("user_prompt", { text, by: "u1" });
const fromPeers = (hop: number, ids = ["m1"]) => ev("user_prompt", { text: "msg", origin: { kind: "peer", messages: ids.map((id) => ({ id, from: "s2" })), hop } });
const notice = () => ev("user_prompt", { text: "Background tasks were lost" });

describe("stricterMode", () => {
  test("approve is stricter than linked, linked than auto, whatever the order", () => {
    expect(stricterMode("auto", "approve")).toBe("approve");
    expect(stricterMode("linked", "auto")).toBe("linked");
    expect(stricterMode("auto", "linked")).toBe("linked");
    expect(stricterMode("auto", "auto")).toBe("auto");
  });
});

describe("turnHop", () => {
  test("a turn a person started is hop 0", () => {
    expect(turnHop([fromPeers(4), person()])).toBe(0);
  });
  test("a turn started by peer messages carries their hop", () => {
    expect(turnHop([person(), fromPeers(3)])).toBe(3);
  });
  test("a prompt with no author and no peer origin (a notice) keeps the previous hop", () => {
    expect(turnHop([fromPeers(5), notice()])).toBe(5);
    expect(turnHop([person(), notice()])).toBe(0);
  });
  test("a person's prompt wins over a peer origin, and an empty author is no person", () => {
    expect(turnHop([fromPeers(4), ev("user_prompt", { text: "x", by: "u1", origin: { kind: "peer", messages: [], hop: 7 } })])).toBe(0);
    expect(turnHop([fromPeers(4), ev("user_prompt", { text: "x", by: "" })])).toBe(4);
  });
  test("a malformed origin (no hop, NaN, not an object) is read as a notice", () => {
    expect(turnHop([fromPeers(2), ev("user_prompt", { text: "x", origin: { kind: "peer", messages: [] } })])).toBe(2);
    expect(turnHop([fromPeers(2), ev("user_prompt", { text: "x", origin: { kind: "peer", messages: [], hop: Number.NaN } })])).toBe(2);
    expect(turnHop([fromPeers(2), ev("user_prompt", "x"), ev("user_prompt", null)])).toBe(2);
  });
  test("an empty log is hop 0", () => {
    expect(turnHop([])).toBe(0);
  });
});

describe("sentThisTurn", () => {
  const sent = (id: string) => ev("message_sent", { id, to: "s2", text: "x", hop: 1 });
  test("counts the messages sent since the last prompt", () => {
    expect(sentThisTurn([sent("a"), person(), sent("b"), sent("c")])).toBe(2);
  });
  test("held messages do not count: the cap bounds what goes without a person", () => {
    expect(sentThisTurn([person(), sent("a"), ev("message_sent", { id: "b", to: "s3", text: "x", hop: 1, held: "mode" })])).toBe(1);
  });
  test("an empty log is 0", () => {
    expect(sentThisTurn([])).toBe(0);
  });
});

describe("decideDelivery", () => {
  const base = { mode: "auto" as const, linked: false, sameWorkspace: true, hop: 1, sentThisTurn: 0 };
  test("auto delivers", () => {
    expect(decideDelivery(base)).toEqual({ deliver: true });
  });
  test("approve always holds for the person", () => {
    expect(decideDelivery({ ...base, mode: "approve" })).toEqual({ deliver: false, held: "mode" });
  });
  test("linked delivers only between linked sessions of one workspace", () => {
    expect(decideDelivery({ ...base, mode: "linked", linked: true })).toEqual({ deliver: true });
    expect(decideDelivery({ ...base, mode: "linked" })).toEqual({ deliver: false, held: "mode" });
    expect(decideDelivery({ ...base, mode: "linked", linked: true, sameWorkspace: false })).toEqual({ deliver: false, held: "mode" });
  });
  test(`the ${MAX_PEER_HOPS + 1}th hop without a person is held as a loop`, () => {
    expect(decideDelivery({ ...base, hop: MAX_PEER_HOPS })).toEqual({ deliver: true });
    expect(decideDelivery({ ...base, hop: MAX_PEER_HOPS + 1 })).toEqual({ deliver: false, held: "loop" });
  });
  test(`more than ${MAX_AUTO_PER_TURN} messages in one turn wait for the person`, () => {
    expect(decideDelivery({ ...base, sentThisTurn: MAX_AUTO_PER_TURN - 1 })).toEqual({ deliver: true });
    expect(decideDelivery({ ...base, sentThisTurn: MAX_AUTO_PER_TURN })).toEqual({ deliver: false, held: "fanout" });
  });
  test("auto delivers across workspaces; a loop is named before the fan-out", () => {
    expect(decideDelivery({ ...base, sameWorkspace: false })).toEqual({ deliver: true });
    expect(decideDelivery({ ...base, hop: MAX_PEER_HOPS + 1, sentThisTurn: MAX_AUTO_PER_TURN })).toEqual({ deliver: false, held: "loop" });
  });
  test("the guards apply to linked delivery too", () => {
    expect(decideDelivery({ ...base, mode: "linked", linked: true, hop: MAX_PEER_HOPS + 1 })).toEqual({ deliver: false, held: "loop" });
  });
});

describe("foldThread", () => {
  const A = { id: "sA", title: "Relance du ping" };
  const B = { id: "sB", title: "Toasts" };
  const sentA = (id: string, extra: object = {}, ts = 10) =>
    ev("message_sent", { id, to: "sB", toTitle: "Toasts", text: `t-${id}`, hop: 1, ...extra }, ts);
  const recvB = (id: string, extra: object = {}, ts = 11) =>
    ev("message_received", { id, from: "sA", fromTitle: "Relance du ping", text: `t-${id}`, hop: 1, ...extra }, ts);

  test("a message seen from both ends is one entry, delivered", () => {
    const t = foldThread([{ session: A, events: [sentA("m1")] }, { session: B, events: [recvB("m1")] }]);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ id: "m1", from: "sA", fromTitle: "Relance du ping", to: "sB", toTitle: "Toasts", text: "t-m1", status: "delivered", ts: 10 });
  });
  test("a message the receiver's agent took in a prompt is read", () => {
    const t = foldThread([{ session: A, events: [sentA("m1")] }, { session: B, events: [recvB("m1"), fromPeers(1, ["m1"])] }]);
    expect(t[0]!.status).toBe("read");
  });
  test("a held message is pending with its reason, then approved or rejected by a person", () => {
    const held = sentA("m2", { held: "loop" });
    expect(foldThread([{ session: A, events: [held] }])[0]).toMatchObject({ status: "held", held: "loop" });
    const rejected = ev("handoff_decided", { handoffId: "m2", kind: "message", decision: "reject", summary: "", by: "u1" }, 20);
    expect(foldThread([{ session: A, events: [held, rejected] }])[0]).toMatchObject({ status: "rejected", decidedBy: "u1" });
    const approved = ev("handoff_decided", { handoffId: "m2", kind: "message", decision: "approve", summary: "", by: "u1" }, 20);
    expect(foldThread([{ session: A, events: [held, approved] }])[0]).toMatchObject({ status: "approved", decidedBy: "u1" });
    expect(foldThread([{ session: A, events: [held, approved] }, { session: B, events: [recvB("m2", { approvedBy: "u1" })] }])[0]).toMatchObject({ status: "delivered", decidedBy: "u1" });
  });
  test("only the receiver's log is known (the sender is in another workspace): the entry stands on it", () => {
    const t = foldThread([{ session: B, events: [recvB("m3", { fromWorkspace: "infra" })] }]);
    expect(t[0]).toMatchObject({ from: "sA", fromTitle: "Relance du ping", fromWorkspace: "infra", to: "sB", toTitle: "Toasts", status: "delivered" });
  });
  test("entries are in time order, and a session's own title fills a missing one", () => {
    const t = foldThread([
      { session: A, events: [sentA("late", {}, 30), sentA("early", { toTitle: undefined }, 5)] },
    ]);
    expect(t.map((m) => m.id)).toEqual(["early", "late"]);
    expect(t[0]!.fromTitle).toBe("Relance du ping");
  });
  test("the receiver's log read first: the sender's side still gives the send time and why it waited", () => {
    const t = foldThread([{ session: B, events: [recvB("m4", {}, 50)] }, { session: A, events: [sentA("m4", { held: "loop" }, 40)] }]);
    expect(t[0]).toMatchObject({ ts: 40, status: "delivered", held: "loop", from: "sA", to: "sB" });
  });
  test("the receiver's text wins: a person may have edited it before approving", () => {
    const t = foldThread([{ session: A, events: [sentA("m8", { held: "mode" })] }, { session: B, events: [recvB("m8", { text: "edited", approvedBy: "u1" })] }]);
    expect(t[0]).toMatchObject({ text: "edited", status: "delivered" });
    const r = foldThread([{ session: B, events: [recvB("m9", { text: "edited" })] }, { session: A, events: [sentA("m9")] }]);
    expect(r[0]!.text).toBe("edited");
  });
  test("read with only the receiver's log", () => {
    expect(foldThread([{ session: B, events: [recvB("m5"), fromPeers(1, ["m5"])] }])[0]!.status).toBe("read");
  });
  test("a decision for an unknown message is ignored; a later rejection does not undo a delivery", () => {
    const dec = (id: string, decision: string) => ev("handoff_decided", { handoffId: id, kind: "message", decision, summary: "", by: "u1" });
    expect(foldThread([{ session: A, events: [dec("nope", "approve")] }])).toEqual([]);
    expect(foldThread([{ session: A, events: [sentA("m6"), dec("m6", "reject")] }, { session: B, events: [recvB("m6")] }])[0]!.status).toBe("delivered");
  });
  test("malformed events do not break the thread", () => {
    const bad = [
      ev("user_prompt", { text: "x", origin: { kind: "peer", hop: 1, messages: 5 } }),
      ev("user_prompt", { text: "x", origin: { kind: "peer", hop: 1, messages: [null, { id: 3 }] } }),
      ev("message_sent", null),
      ev("message_received", "x"),
      ev("message_sent", { id: "m7", to: "sB", text: "x", hop: 1, held: "whatever" }),
    ];
    const t = foldThread([{ session: A, events: bad }]);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ id: "m7", status: "held", held: "mode" });
  });
  test("old message events without an id (before the thread) are left out", () => {
    expect(foldThread([{ session: A, events: [ev("message_sent", { to: "sB", direct: true, text: "old" })] }])).toEqual([]);
  });
});

describe("prompts written by another session's agent (session_prompt)", () => {
  const byAgent = (hop: number) => ev("user_prompt", { text: "do it", by: "agent:p1", onBehalfOf: "u1", hop });
  test("they do not reset the chain as a person's prompt would: their hop carries on", () => {
    expect(turnHop([person(), byAgent(3)])).toBe(3);
    expect(turnHop([byAgent(3), person()])).toBe(0);
  });
  test("one without a hop counts as one more step, never as a person", () => {
    expect(turnHop([fromPeers(2), ev("user_prompt", { text: "x", by: "agent:p1" })])).toBe(3);
  });
});

describe("decideDelivery: between a session and its own sub-sessions", () => {
  const base = { mode: "approve" as const, linked: false, sameWorkspace: true, hop: 1, sentThisTurn: 0 };
  test("an unattended sender talks to its parent or descendants directly, whatever the setting", () => {
    expect(decideDelivery({ ...base, family: true, senderUnattended: true })).toEqual({ deliver: true });
    expect(decideDelivery({ ...base, mode: "linked", family: true, senderUnattended: true })).toEqual({ deliver: true });
  });
  test("an attended sender, a stranger, or another workspace keep the setting", () => {
    expect(decideDelivery({ ...base, family: true, senderUnattended: false })).toEqual({ deliver: false, held: "mode" });
    expect(decideDelivery({ ...base, family: false, senderUnattended: true })).toEqual({ deliver: false, held: "mode" });
    expect(decideDelivery({ ...base, family: true, senderUnattended: true, sameWorkspace: false })).toEqual({ deliver: false, held: "mode" });
  });
  test("the loop and fan-out guards still hold", () => {
    expect(decideDelivery({ ...base, family: true, senderUnattended: true, hop: MAX_PEER_HOPS + 1 })).toEqual({ deliver: false, held: "loop" });
    expect(decideDelivery({ ...base, family: true, senderUnattended: true, sentThisTurn: MAX_AUTO_PER_TURN })).toEqual({ deliver: false, held: "fanout" });
  });
});
