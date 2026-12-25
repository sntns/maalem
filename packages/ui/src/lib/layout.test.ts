import { beforeAll, describe, expect, test, vi } from "vitest";

// the module remembers choices in localStorage, which the node test environment lacks
const data = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
let m: typeof import("./layout");
beforeAll(async () => {
  m = await import("./layout");
});

describe("side panel", () => {
  test("shown when docked, on a page it goes with", () => {
    expect(m.panelShown({ sidebarOpen: true, view: "session", maximized: false })).toBe(true);
    expect(m.panelShown({ sidebarOpen: false, view: "session", maximized: false })).toBe(false);
    expect(m.panelShown({ sidebarOpen: true, view: "settings", maximized: false })).toBe(false);
  });
  test("gives way to a maximized pane without forgetting it was docked", () => {
    expect(m.panelShown({ sidebarOpen: true, view: "session", maximized: true })).toBe(false);
  });
});
