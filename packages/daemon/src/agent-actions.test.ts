import { describe, expect, test } from "bun:test";
import type { SessionEvent } from "@maalem/protocol";
import { AGENT_LIMITS, ActionRefused, SpawnSlots, actionTarget, ancestors, checkClose, depthOf, rootOf, sessionNodes, spawnedByKey, spawnedThisTurn, type CreateRequest, type SessionNode } from "./agent-actions.js";

const NOW = 10 * 3_600_000;
const node = (id: string, parentId?: string, o: Partial<SessionNode> = {}): SessionNode => ({ id, workspaceId: "w", parentId, open: true, createdAt: NOW - 1000, ...o });
const map = (...n: SessionNode[]) => new Map(n.map((x) => [x.id, x]));
let seq = 0;
const ev = (kind: string, data: unknown = {}): SessionEvent => ({ seq: ++seq, ts: seq, kind, data });
const spawned = (id: string, key: string) => ev("session_spawned", { id, key, by: "agent:p", onBehalfOf: "u" });
const ask = (nodes: Map<string, SessionNode>, o: Partial<CreateRequest> = {}): CreateRequest => ({ caller: "p", key: "k", nodes, events: [ev("user_prompt", { text: "go" })], now: NOW, ...o });
const slotOf = (v: ReturnType<SpawnSlots["reserve"]>) => {
  if (!("slot" in v)) throw new Error("expected a slot");
  return v.slot;
};

describe("the tree of sessions", () => {
  test("ancestors, depth and root follow parents; a gone parent still counts; bad data never loops", () => {
    const nodes = map(node("p"), node("c", "p"), node("g", "c"), node("orphan", "gone"), node("x", "y"), node("y", "x"));
    expect(ancestors("g", nodes)).toEqual(["c", "p"]);
    expect([depthOf("p", nodes), depthOf("c", nodes), depthOf("g", nodes)]).toEqual([0, 1, 2]);
    expect(rootOf("g", nodes)).toBe("p");
    expect(rootOf("p", nodes)).toBe("p");
    expect(depthOf("orphan", nodes)).toBe(1);
    expect(ancestors("x", nodes)).toEqual(["y"]);
  });
  test("sessionNodes reads open from the state", () => {
    expect(sessionNodes([{ id: "a", state: "closed", createdAt: 1, workspaceId: "w", parentId: "p" }]).get("a")).toEqual({ id: "a", workspaceId: "w", parentId: "p", open: false, createdAt: 1 });
  });
});

describe("actionTarget", () => {
  const nodes = map(node("p"), node("c", "p"), node("g", "c"), node("human"), node("other", undefined, { workspaceId: "w2" }), node("far", "p", { workspaceId: "w2" }), node("nows", undefined, { workspaceId: undefined }));
  test("an agent acts on its sub-sessions and theirs", () => {
    expect(actionTarget("p", "c", nodes).id).toBe("c");
    expect(actionTarget("p", "g", nodes).id).toBe("g");
  });
  test("never on itself, its parent, a sibling tree, a session a person started, or another workspace", () => {
    expect(() => actionTarget("p", "p", nodes)).toThrow("itself");
    expect(() => actionTarget("c", "p", nodes)).toThrow("sessions you started");
    expect(() => actionTarget("g", "c", nodes)).toThrow("sessions you started");
    expect(() => actionTarget("p", "human", nodes)).toThrow("sessions you started");
    expect(() => actionTarget("p", "other", nodes)).toThrow("Unknown session");
    expect(() => actionTarget("p", "far", nodes)).toThrow("Unknown session"); // its own child, moved to another workspace
    expect(() => actionTarget("p", "nope", nodes)).toThrow(ActionRefused);
    expect(() => actionTarget("nows", "p", nodes)).toThrow("no workspace");
  });
});

describe("idempotency and turns, from the caller's log", () => {
  test("a key finds the session it started; another caller's log knows nothing of it", () => {
    const log = [spawned("s1", "a"), spawned("s2", "b")];
    expect(spawnedByKey(log, "b")).toBe("s2");
    expect(spawnedByKey(log, "c")).toBeUndefined();
    expect(spawnedByKey([], "b")).toBeUndefined();
  });
  test("only the creations since the last prompt count for the turn", () => {
    expect(spawnedThisTurn([spawned("s1", "a"), ev("user_prompt"), spawned("s2", "b"), ev("update"), spawned("s3", "c")])).toBe(2);
    expect(spawnedThisTurn([])).toBe(0);
  });
});

describe("SpawnSlots", () => {
  test("a retried key gets the existing session back, without taking a place", () => {
    const slots = new SpawnSlots();
    const nodes = map(node("p"));
    expect(slots.reserve(ask(nodes, { events: [spawned("s1", "k")] }))).toEqual({ existing: "s1" });
    expect(() => slots.reserve(ask(nodes, { key: " " }))).toThrow('"key" is required');
    expect(() => slots.reserve(ask(nodes, { key: "x".repeat(101) }))).toThrow('"key" is required');
  });
  test("the same key twice while the first start is under way is refused; released, it is free again", () => {
    const slots = new SpawnSlots();
    const nodes = map(node("p"));
    const first = slotOf(slots.reserve(ask(nodes)));
    expect(() => slots.reserve(ask(nodes))).toThrow("already being started");
    expect("slot" in slots.reserve(ask(nodes, { key: "other" }))).toBe(true); // another key is another creation
    first.release();
    expect("slot" in slots.reserve(ask(nodes))).toBe(true);
  });
  test("a session two levels down starts none", () => {
    const slots = new SpawnSlots();
    const nodes = map(node("top"), node("c", "top"), node("p", "c"));
    expect(() => slots.reserve(ask(nodes))).toThrow(`deeper than ${AGENT_LIMITS.maxDepth}`);
    expect("slot" in slots.reserve(ask(nodes, { caller: "c" }))).toBe(true);
  });
  test("open sub-sessions are capped, places being taken count, closed ones do not", () => {
    const slots = new SpawnSlots({ ...AGENT_LIMITS, openChildren: 3 });
    const nodes = map(node("p"), node("c1", "p"), node("c2", "p", { open: false }));
    slotOf(slots.reserve(ask(nodes, { key: "a" })));
    slotOf(slots.reserve(ask(nodes, { key: "b" })));
    expect(() => slots.reserve(ask(nodes, { key: "c" }))).toThrow("3 open sub-sessions");
  });
  test("the workspace's open agent-started sessions are capped; sessions people started do not count", () => {
    const slots = new SpawnSlots({ ...AGENT_LIMITS, openPerWorkspace: 2 });
    const nodes = map(node("p"), node("q"), node("h1"), node("h2"), node("q1", "q"), node("elsewhere", "x", { workspaceId: "w2" }));
    slotOf(slots.reserve(ask(nodes)));
    expect(() => slots.reserve(ask(nodes, { key: "b" }))).toThrow("2 open sessions started by agents");
  });
  test("at most so many per turn, counting the log and the places being taken", () => {
    const slots = new SpawnSlots({ ...AGENT_LIMITS, perTurn: 2 });
    const nodes = map(node("p"));
    const events = [spawned("old", "o"), ev("user_prompt"), spawned("s1", "a")];
    slotOf(slots.reserve(ask(nodes, { events, key: "b" })));
    expect(() => slots.reserve(ask(nodes, { events, key: "c" }))).toThrow("2 sessions in this turn");
    // a new turn starts the count again: only the place still held counts (1 of 2)
    expect("slot" in slots.reserve(ask(nodes, { events: [...events, ev("user_prompt")], key: "c" }))).toBe(true);
  });
  test("the hourly cap covers the whole tree, older starts drop out, and removed sessions keep counting", () => {
    const slots = new SpawnSlots({ ...AGENT_LIMITS, perHourPerRoot: 3 });
    const nodes = map(node("p"), node("c", "p"), node("old", "p", { open: false, createdAt: NOW - 2 * 3_600_000 }), node("g", "c", { open: false }));
    // c and g are in the last hour (g closed still counts); old is not
    slotOf(slots.reserve(ask(nodes, { caller: "c", key: "a" }))).done("gone"); // started, then removed: no longer a node
    expect(() => slots.reserve(ask(nodes, { key: "b" }))).toThrow("3 sessions were already started from this tree");
    expect("slot" in slots.reserve(ask(nodes, { key: "b", now: NOW + 3_600_000 }))).toBe(true); // an hour later
    const other = map(node("q"));
    expect("slot" in slots.reserve(ask(other, { caller: "q" }))).toBe(true); // another tree
  });
  test("done frees the place (the session now counts from its own row) and is idempotent", () => {
    const slots = new SpawnSlots({ ...AGENT_LIMITS, openChildren: 1 });
    const nodes = map(node("p"));
    const s = slotOf(slots.reserve(ask(nodes)));
    s.done("c1");
    s.done("c1");
    expect("slot" in slots.reserve(ask(nodes, { key: "b" }))).toBe(true);
  });
  test("a closed or unknown caller starts nothing", () => {
    const slots = new SpawnSlots();
    expect(() => slots.reserve(ask(map(node("p", undefined, { open: false }))))).toThrow("unknown session");
    expect(() => slots.reserve(ask(map(node("p", undefined, { workspaceId: undefined }))))).toThrow("no workspace");
  });
});

describe("checkClose", () => {
  test("archiving is always allowed", () => {
    expect(() => checkClose(false, undefined)).not.toThrow();
    expect(() => checkClose(false, [{ mount: "api", unpushed: 3, uncommitted: 2 }])).not.toThrow();
  });
  test("removing is allowed only when nothing would be lost, in every repository", () => {
    expect(() => checkClose(true, [{ mount: "api", unpushed: 0, uncommitted: 0 }, { mount: "web", unpushed: 0, uncommitted: 0 }])).not.toThrow();
    expect(() => checkClose(true, [{ mount: "api", unpushed: 0, uncommitted: 0 }, { mount: "web", unpushed: 2, uncommitted: 1 }])).toThrow("web: 2 unpushed commit(s), 1 uncommitted file(s)");
    expect(() => checkClose(true, [{ mount: "api", unpushed: 0, uncommitted: 4 }])).toThrow("archive it instead");
    expect(() => checkClose(true, undefined)).toThrow("could not be read");
  });
});
