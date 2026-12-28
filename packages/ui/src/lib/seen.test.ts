import { describe, expect, test } from "vitest";
import { createSeen } from "./seen";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("turns offered", () => {
  test("remembers, per session and across reloads, the last turn the Review opened on or passed over", () => {
    const store = memory();
    const a = createSeen(store);
    expect(a.turnOffered.value.s1).toBeUndefined();
    a.markOffered("s1", 9);
    a.markOffered("s1", 4); // never backwards
    expect(createSeen(store).turnOffered.value.s1).toBe(9);
  });
});

describe("turns offered, two windows", () => {
  test("a window keeps what another one wrote for other sessions", () => {
    const store = memory();
    const a = createSeen(store);
    const b = createSeen(store);
    a.markOffered("s1", 9);
    b.markOffered("s2", 3);
    expect(createSeen(store).turnOffered.value).toEqual({ s1: 9, s2: 3 });
  });
});
