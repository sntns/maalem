import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

// the module remembers choices in localStorage, which the node test environment lacks
const data = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
let m: typeof import("./activity");
beforeAll(async () => {
  m = await import("./activity");
});

describe("order of the column's list", () => {
  beforeEach(() => {
    m.activityOrder.value = [];
    m.activityHidden.value = [];
  });
  test("core items come first, in a fixed natural order; neither the sessions nor a session's files are in it", () => {
    const keys = m.allItems.value.map((i) => i.key);
    expect(keys.slice(0, 2)).toEqual(["messages", "tasks"]);
    expect(keys).not.toContain("explorer");
    expect(keys).not.toContain("sessions");
  });
  test("moving an entry puts it before the target and is remembered", async () => {
    m.moveItem("tasks", "messages");
    expect(m.visibleItems.value.map((i) => i.key).slice(0, 2)).toEqual(["tasks", "messages"]);
    await Promise.resolve();
    expect(m.activityOrder.value).toContain("tasks");
  });
  test("hiding removes an entry and showing brings it back; the last one stays", () => {
    m.hideItem("tasks");
    expect(m.visibleItems.value.some((i) => i.key === "tasks")).toBe(false);
    m.showItem("tasks");
    expect(m.visibleItems.value.some((i) => i.key === "tasks")).toBe(true);
    for (const i of [...m.visibleItems.value]) m.hideItem(i.key);
    expect(m.visibleItems.value.length).toBe(1);
  });
});
