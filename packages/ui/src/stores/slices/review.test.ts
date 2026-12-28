import { describe, expect, test } from "vitest";
import { reactive, ref } from "vue";
import type { ClientMessage, ReviewComment, SessionEvent, UserInfo } from "@maalem/protocol";
import type { Turn } from "@/lib/turns";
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

describe("where the review opens", () => {
  const turn = (seq: number, ts = seq) => ({ seq, ts, n: seq, outside: false, files: [], adds: 0, dels: 0, more: 0, reviewable: true }) as Turn;
  test("without a choice for the session: its first turn not read yet, then its last one, then what main lacks", () => {
    const turns = ref<Turn[]>([turn(2), turn(4)]);
    const events = reactive<Record<string, SessionEvent[]>>({ a: [] });
    const r = createReview({ send: () => {}, selectedId: ref("a"), events, me: ref({ id: "ada" } as UserInfo), turns: () => turns.value });
    expect(r.reviewScope.value).toEqual({ scope: "turn", seq: 2 });
    events.a = [{ seq: 5, ts: 5, kind: "turns_seen", data: { seqs: [2], by: "ada" } }];
    expect(r.reviewScope.value).toEqual({ scope: "turn", seq: 4 });
    r.turnsSeenFrom.value = 10; // both before the review began: read
    expect(r.reviewScope.value).toEqual({ scope: "turn", seq: 4 });
    turns.value = [];
    expect(r.reviewScope.value).toEqual({ scope: "pending" });
  });
  test("a choice made for the session stays", () => {
    const r = createReview({ send: () => {}, selectedId: ref("a"), events: reactive({}), me: ref(undefined), turns: () => [turn(2)] });
    r.setReviewScope({ scope: "all" });
    expect(r.reviewScope.value).toEqual({ scope: "all" });
  });
  test("the turns to read, counted for this person", () => {
    const events = reactive<Record<string, SessionEvent[]>>({ a: [{ seq: 5, ts: 5, kind: "turns_seen", data: { seqs: [2], by: "ada" } }] });
    const r = createReview({ send: () => {}, selectedId: ref("a"), events, me: ref({ id: "ada" } as UserInfo), turns: () => [turn(2), turn(4), { ...turn(6), reviewable: false }] });
    expect(r.unseenTurns.value.map((t) => t.seq)).toEqual([4]);
  });
});

describe("what the Review shows stays put while it is read", () => {
  test("pinning keeps the turn it opened on when that turn gets read", () => {
    const turn = (seq: number) => ({ seq, ts: seq, n: seq, outside: false, files: [], adds: 0, dels: 0, more: 0, reviewable: true }) as Turn;
    const events = reactive<Record<string, SessionEvent[]>>({ a: [] });
    const r = createReview({ send: () => {}, selectedId: ref("a"), events, me: ref({ id: "ada" } as UserInfo), turns: () => [turn(2), turn(4)] });
    r.pinReviewScope();
    events.a = [{ seq: 5, ts: 5, kind: "turns_seen", data: { seqs: [2], by: "ada" } }];
    expect(r.reviewScope.value).toEqual({ scope: "turn", seq: 2 });
  });
  test("pinning leaves a choice already made alone", () => {
    const r = createReview({ send: () => {}, selectedId: ref("a"), events: reactive({}), me: ref(undefined), turns: () => [] });
    r.setReviewScope({ scope: "all" });
    r.pinReviewScope();
    expect(r.reviewScope.value).toEqual({ scope: "all" });
  });
});
