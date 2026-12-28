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
  test("a maximized pane only takes it away on the session page, which is where the pane is", () => {
    expect(m.panelShown({ sidebarOpen: true, view: "task", maximized: true })).toBe(true);
    expect(m.panelShown({ sidebarOpen: true, view: "external", maximized: true })).toBe(true);
  });
  test("Escape restores a maximized pane, unless it is for a field or something on top", () => {
    expect(m.escapeRestoresPane({ maximized: true, inField: false, overlay: false })).toBe(true);
    expect(m.escapeRestoresPane({ maximized: false, inField: false, overlay: false })).toBe(false);
    expect(m.escapeRestoresPane({ maximized: true, inField: true, overlay: false })).toBe(false);
    expect(m.escapeRestoresPane({ maximized: true, inField: false, overlay: true })).toBe(false);
  });
});

describe("explorerSource", () => {
  const mount = (repoId: string, own: boolean) => ({ repoId, repo: `/r/${repoId}`, worktree: own ? `/w/${repoId}` : `/r/${repoId}` });
  test("no session open: the repositories, nothing to choose", () => {
    expect(m.explorerSource({ repoIds: ["a"], chosen: "session" })).toEqual({ mode: "repos", switchable: false });
  });
  test("a session in the repositories' own folders, all of them: one tree, the session's", () => {
    expect(m.explorerSource({ session: { mounts: [mount("a", false)] }, repoIds: ["a"], chosen: "repos" })).toEqual({ mode: "session", switchable: false });
  });
  test("a session with its own worktree: the person chooses", () => {
    expect(m.explorerSource({ session: { mounts: [mount("a", true)] }, repoIds: ["a"], chosen: "repos" })).toEqual({ mode: "repos", switchable: true });
    expect(m.explorerSource({ session: { mounts: [mount("a", true)] }, repoIds: ["a"], chosen: "session" })).toEqual({ mode: "session", switchable: true });
  });
  test("a workspace repository the session does not work on: the person chooses", () => {
    expect(m.explorerSource({ session: { mounts: [mount("a", false)] }, repoIds: ["a", "b"], chosen: "repos" })).toEqual({ mode: "repos", switchable: true });
  });
});
