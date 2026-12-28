import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

// the module remembers choices in localStorage, which the node test environment lacks
const data = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
let m: typeof import("./activity");
beforeAll(async () => {
  m = await import("./activity");
});

describe("activity bar order", () => {
  beforeEach(() => {
    m.activityOrder.value = [];
    m.activityHidden.value = [];
  });
  test("core items come first, in a fixed natural order; the session's files are not an icon of the bar", () => {
    const keys = m.allItems.value.map((i) => i.key);
    expect(keys.slice(0, 2)).toEqual(["tasks", "messages"]);
    expect(keys).not.toContain("explorer");
    expect(keys).not.toContain("sessions");
  });
  test("moving an icon puts it before the target and is remembered", async () => {
    m.moveItem("messages", "tasks");
    expect(m.visibleItems.value.map((i) => i.key).slice(0, 2)).toEqual(["messages", "tasks"]);
    await Promise.resolve();
    expect(m.activityOrder.value).toContain("messages");
  });
  test("hiding removes an icon and showing brings it back; the last one stays", () => {
    m.hideItem("tasks");
    expect(m.visibleItems.value.some((i) => i.key === "tasks")).toBe(false);
    m.showItem("tasks");
    expect(m.visibleItems.value.some((i) => i.key === "tasks")).toBe(true);
    for (const i of [...m.visibleItems.value]) m.hideItem(i.key);
    expect(m.visibleItems.value.length).toBe(1);
  });
});
