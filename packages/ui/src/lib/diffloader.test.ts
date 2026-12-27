import { describe, expect, test } from "vitest";
import { createDiffLoader } from "./diffloader";

type Answer = { v: string; error?: string };

/** A fetch whose answers the test releases by hand, in any order. */
function harness(o: { max?: number } = {}) {
  const asked: string[] = [];
  const waiting: { key: string; resolve: (a: Answer) => void }[] = [];
  const shown: (string | null)[] = [];
  const loader = createDiffLoader<Answer>({
    fetch: (key) => {
      asked.push(key);
      return new Promise((resolve) => waiting.push({ key, resolve }));
    },
    immutable: (key) => key.startsWith("turn"),
    show: (key, a) => shown.push(a ? `${key}=${a.v}${a.error ? "!" : ""}` : null),
    ...(o.max ? { max: o.max } : {}),
  });
  const answer = async (i: number, v: string, error?: string) => {
    const [w] = waiting.splice(i, 1);
    w!.resolve({ v, ...(error ? { error } : {}) });
    await Promise.resolve();
    await Promise.resolve();
  };
  return { loader, asked, waiting, shown, answer };
}

describe("createDiffLoader", () => {
  test("asks for what is wanted and shows the answer", async () => {
    const h = harness();
    h.loader.want("pending");
    expect(h.asked).toEqual(["pending"]);
    await h.answer(0, "p1");
    expect(h.shown).toEqual(["pending=p1"]);
  });

  test("a turn is asked once: its diff never changes", async () => {
    const h = harness();
    h.loader.want("turn:2");
    await h.answer(0, "t2");
    h.loader.want("pending");
    h.loader.want("turn:2");
    expect(h.asked).toEqual(["turn:2", "pending"]);
    expect(h.shown.at(-1)).toBe("turn:2=t2");
    h.loader.moved(); // the session's diff moved: a turn shown is not asked again
    expect(h.asked).toEqual(["turn:2", "pending"]);
  });

  test("a late answer for what is no longer wanted is not shown, even after a kept one", async () => {
    const h = harness();
    h.loader.want("turn:2");
    await h.answer(0, "t2");
    h.loader.want("turn:3"); // asked, slow
    h.loader.want("turn:2"); // kept: shown at once
    await h.answer(0, "t3");
    expect(h.shown).toEqual(["turn:2=t2", "turn:2=t2"]);
    h.loader.want("turn:3"); // its answer was kept for next time
    expect(h.shown.at(-1)).toBe("turn:3=t3");
    expect(h.asked).toEqual(["turn:2", "turn:3"]);
  });

  test("the same thing wanted twice while it is on its way is asked once (mounting)", () => {
    const h = harness();
    h.loader.want("pending");
    h.loader.activate();
    h.loader.want("pending");
    expect(h.asked).toEqual(["pending"]);
  });

  test("what moved while a request was on its way is asked again when it comes back", async () => {
    const h = harness();
    h.loader.want("pending");
    h.loader.moved();
    expect(h.asked).toEqual(["pending"]);
    await h.answer(0, "old");
    expect(h.asked).toEqual(["pending", "pending"]);
    await h.answer(0, "new");
    expect(h.shown).toEqual(["pending=old", "pending=new"]);
  });

  test("closed, it asks nothing; opened again, it asks for what moved or changed meanwhile", async () => {
    const h = harness();
    h.loader.want("pending");
    await h.answer(0, "p1");
    h.loader.deactivate();
    h.loader.moved();
    h.loader.want("turn:4");
    expect(h.asked).toEqual(["pending"]);
    h.loader.activate();
    expect(h.asked).toEqual(["pending", "turn:4"]);
  });

  test("closed and opened again with nothing new: nothing asked", async () => {
    const h = harness();
    h.loader.want("pending");
    await h.answer(0, "p1");
    h.loader.deactivate();
    h.loader.activate();
    expect(h.asked).toEqual(["pending"]);
  });

  test("an answer that failed is shown, not kept, and asked again when the view comes back", async () => {
    const h = harness();
    h.loader.want("turn:2");
    await h.answer(0, "", "expired");
    expect(h.shown).toEqual(["turn:2=!"]);
    h.loader.deactivate();
    h.loader.activate();
    expect(h.asked).toEqual(["turn:2", "turn:2"]);
  });

  test("nothing wanted shows nothing and drops a late answer", async () => {
    const h = harness();
    h.loader.want("pending");
    h.loader.want(null);
    await h.answer(0, "late");
    expect(h.shown).toEqual([null]);
  });

  test("keeps a bounded number of turns", async () => {
    const h = harness({ max: 2 });
    for (const k of ["turn:1", "turn:2", "turn:3"]) {
      h.loader.want(k);
      await h.answer(0, k);
    }
    h.loader.want("turn:1");
    expect(h.asked).toEqual(["turn:1", "turn:2", "turn:3", "turn:1"]);
  });

  test("a move while on its way, then closed before the answer: asked again when opened", async () => {
    const h = harness();
    h.loader.want("pending");
    h.loader.moved();
    h.loader.deactivate();
    await h.answer(0, "old");
    expect(h.asked).toEqual(["pending"]);
    h.loader.activate();
    expect(h.asked).toEqual(["pending", "pending"]);
  });

  test("a move while another view is wanted: going back does not show the answer from before the move", async () => {
    const h = harness();
    h.loader.want("pending");
    h.loader.want("all");
    h.loader.moved(); // "pending" is still on its way, asked before the move
    h.loader.want("pending");
    await h.answer(0, "before");
    expect(h.asked.filter((k) => k === "pending")).toHaveLength(2);
  });
});
