import { beforeAll, describe, expect, test, vi } from "vitest";

// the module remembers choices in localStorage, which the node test environment lacks
const data = new Map<string, string>([["maalem.sidebar.open", "0"]]);
vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
let m: typeof import("./layout");
beforeAll(async () => {
  m = await import("./layout");
});

describe("left column", () => {
  test("shown on every page unless the person hid it", () => {
    for (const view of ["session", "task", "settings", "workspace"]) {
      expect(m.columnShown({ open: true, view, maximized: false })).toBe(true);
      expect(m.columnShown({ open: false, view, maximized: false })).toBe(false);
    }
  });
  test("a side panel hidden before the column existed does not hide it", () => {
    expect(m.navOpen.value).toBe(true);
  });
  test("gives way to a maximized pane, only on the session page, which is where the pane is", () => {
    expect(m.columnShown({ open: true, view: "session", maximized: true })).toBe(false);
    expect(m.columnShown({ open: true, view: "task", maximized: true })).toBe(true);
  });
  test("Escape restores a maximized pane, unless it is for a field or something on top", () => {
    expect(m.escapeRestoresPane({ maximized: true, inField: false, overlay: false })).toBe(true);
    expect(m.escapeRestoresPane({ maximized: false, inField: false, overlay: false })).toBe(false);
    expect(m.escapeRestoresPane({ maximized: true, inField: true, overlay: false })).toBe(false);
    expect(m.escapeRestoresPane({ maximized: true, inField: false, overlay: true })).toBe(false);
  });
});

