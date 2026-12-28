import type { HandoffInfo, ThreadMessage } from "@maalem/protocol";
import { describe, expect, test } from "vitest";
import { threadPeople, threadView } from "./threadview";

const msg = (id: string, from: string, to: string, ts: number, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ id, from, fromTitle: `T-${from}`, to, toTitle: `T-${to}`, text: id, ts, hop: 1, status: "delivered", ...extra });
const pending = (id: string, from: string, to: string, createdAt: number): HandoffInfo => ({ id, kind: "message", from, to, text: `h-${id}`, summary: "", status: "pending", createdAt });

describe("threadView", () => {
  test("a pending message the logs do not tell (from before the thread) still shows, held, in time order", () => {
    const v = threadView([msg("a", "s1", "s2", 10), msg("c", "s2", "s1", 30)], [pending("b", "s1", "s2", 20)], "");
    expect(v.map((m) => [m.id, m.status])).toEqual([["a", "delivered"], ["b", "held"], ["c", "delivered"]]);
    expect(v[1]).toMatchObject({ text: "h-b", held: "mode", pending: true });
  });
  test("a decided one the logs do not tell is shown with its decision, to read only, and never twice", () => {
    const old: HandoffInfo = { ...pending("o", "s1", "s2", 5), status: "approved", decidedAt: 6, decidedBy: "u1" };
    const no: HandoffInfo = { ...pending("n", "s2", "s1", 7), status: "rejected", decidedAt: 8 };
    const v = threadView([msg("a", "s1", "s2", 10)], [old, no, { ...old, id: "a" }], "");
    expect(v.map((m) => [m.id, m.status, m.pending, !!m.older])).toEqual([["o", "approved", false, true], ["n", "rejected", false, true], ["a", "delivered", false, false]]);
    expect(v[0]).toMatchObject({ text: "h-o", ts: 5, decidedBy: "u1" });
  });
  test("a held message is pending while its handoff is; a decided one is not", () => {
    const v = threadView([msg("a", "s1", "s2", 10, { status: "held", held: "loop" })], [pending("a", "s1", "s2", 10)], "");
    expect(v[0]).toMatchObject({ pending: true, held: "loop" });
    expect(threadView([msg("a", "s1", "s2", 10, { status: "held", held: "loop" })], [], "")[0]!.pending).toBe(false);
  });
  test("contract proposals are not messages", () => {
    expect(threadView([], [{ ...pending("x", "s1", "s2", 1), kind: "contract" }], "")).toEqual([]);
  });
  test("filtering on a session keeps what it sent or received", () => {
    const all = [msg("a", "s1", "s2", 10), msg("b", "s2", "s3", 20), msg("c", "s3", "s1", 30)];
    expect(threadView(all, [], "s1").map((m) => m.id)).toEqual(["a", "c"]);
  });
});

describe("threadPeople", () => {
  test("every session that wrote or was written to, once, by first appearance, with its title", () => {
    expect(threadPeople([msg("a", "s1", "s2", 10), msg("b", "s2", "s3", 20, { toTitle: undefined })])).toEqual([
      { id: "s1", title: "T-s1" },
      { id: "s2", title: "T-s2" },
      { id: "s3", title: "s3" },
    ]);
  });
});
