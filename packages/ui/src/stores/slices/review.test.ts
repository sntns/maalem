import { describe, expect, test } from "vitest";
import { reactive, ref } from "vue";
import type { ClientMessage, ReviewComment, SessionEvent, UserInfo } from "@maalem/protocol";
import { createReview } from "./review";

const c = (id: string, status: ReviewComment["status"]) => ({ id, status }) as unknown as ReviewComment;

describe("review slice", () => {
  test("sends nothing without a selected session, and addresses the selected one otherwise", () => {
    const sent: ClientMessage[] = [];
    const selectedId = ref<string | null>(null);
    const r = createReview({ send: (m) => sent.push(m), selectedId, events: reactive({}), me: ref(undefined) });
    r.removeComment("x");
    r.sendReview(" hi ");
    expect(sent).toEqual([]);
    selectedId.value = "s1";
    r.removeComment("x");
    r.sendReview("  ");
    r.startReview("", "");
    expect(sent).toEqual([
      { t: "comment_delete", session: "s1", id: "x" },
      { t: "review_send", session: "s1", general: undefined },
      { t: "review_start", session: "s1", agent: undefined, model: undefined },
    ]);
  });
  test("comments follow the selection and split by status", () => {
    const selectedId = ref<string | null>("a");
    const r = createReview({ send: () => {}, selectedId, events: reactive({}), me: ref(undefined) });
    r.setComments("a", [c("1", "open"), c("2", "proposed"), c("3", "resolved")]);
    r.setComments("b", [c("4", "open")]);
    expect(r.openComments.value.map((x) => x.id)).toEqual(["1"]);
    expect(r.proposedComments.value.map((x) => x.id)).toEqual(["2"]);
    selectedId.value = "b";
    expect(r.sessionComments.value.map((x) => x.id)).toEqual(["4"]);
  });
});

describe("turns read", () => {
  const seen = (seq: number, seqs: number[], by: string, back = false) => ({ seq, ts: seq, kind: "turns_seen", data: { seqs, by, ...(back ? { seen: false } : {}) } });
  test("the selected session's turns this person read, from its log", () => {
    const selectedId = ref<string | null>("a");
    const events = reactive<Record<string, SessionEvent[]>>({ a: [seen(5, [2, 4], "ada"), seen(6, [3], "bob"), seen(7, [4], "ada", true)], b: [seen(2, [9], "ada")] });
    const r = createReview({ send: () => {}, selectedId, events, me: ref({ id: "ada" } as UserInfo) });
    expect([...r.seenTurns.value]).toEqual([2]);
    selectedId.value = "b";
    expect([...r.seenTurns.value]).toEqual([9]);
  });
  test("nobody signed in has read nothing", () => {
    const r = createReview({ send: () => {}, selectedId: ref("a"), events: reactive({ a: [seen(5, [2], "ada")] }), me: ref(undefined) });
    expect(r.seenTurns.value.size).toBe(0);
  });
  test("marking turns read or to read again tells the daemon, for the selected session only", () => {
    const sent: ClientMessage[] = [];
    const selectedId = ref<string | null>(null);
    const r = createReview({ send: (m) => sent.push(m), selectedId, events: reactive({}), me: ref({ id: "ada" } as UserInfo) });
    r.markTurnsSeen([2], true);
    selectedId.value = "s1";
    r.markTurnsSeen([2, 4], true);
    r.markTurnsSeen([4], false);
    r.markTurnsSeen([], true);
    expect(sent).toEqual([
      { t: "turns_seen", session: "s1", seqs: [2, 4], seen: true },
      { t: "turns_seen", session: "s1", seqs: [4], seen: false },
    ]);
  });
});
