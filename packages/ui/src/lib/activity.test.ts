import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

// the module remembers choices in localStorage, which the node test environment lacks
const data = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
const store = { wsTasks: [] as unknown[], ciRepos: undefined as unknown[] | undefined, view: { kind: "session" } as { kind: string; key?: string } };
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
let m: typeof import("./activity");
beforeAll(async () => {
  m = await import("./activity");
});

describe("order of the Overview's tabs", () => {
  beforeEach(() => {
    m.activityOrder.value = [];
    m.activityHidden.value = [];
  });
  test("the CI, the repositories, the messages and the tasks keep their natural order; neither the sessions nor a session's files are in it", () => {
    const keys = m.allItems.value.map((i) => i.key);
    expect(keys.slice(0, 4)).toEqual(["ci", "repos", "messages", "tasks"]);
    expect(keys).not.toContain("explorer");
    expect(keys).not.toContain("sessions");
  });
  test("moving an entry puts it before the target and is remembered", async () => {
    m.moveItem("tasks", "messages");
    expect(m.visibleItems.value.map((i) => i.key).slice(1, 4)).toEqual(["repos", "tasks", "messages"]);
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

describe("the Overview's tabs", () => {
  beforeEach(() => {
    m.activityOrder.value = [];
    m.activityHidden.value = [];
    store.wsTasks = [];
    store.ciRepos = undefined;
  });
  const keys = () => m.overviewTabs.value.map((x) => x.key), more = () => m.overviewMore.value.map((x) => x.key);
  test("the agents first; Tasks only where there is one, otherwise by name in More", async () => {
    expect(keys()).toEqual(["overview", "repos", "messages"]);
    expect(more()).toEqual(["ci", "tasks"]);
    store.wsTasks = [{}];
    m.activityOrder.value = ["tasks", "messages"]; // the store here is not reactive: a new order asks again
    expect(keys()).toEqual(["overview", "tasks", "messages", "repos"]);
    expect(more()).toEqual(["ci"]);
    store.ciRepos = [{}];
    m.activityOrder.value = [];
    expect(keys()).toEqual(["overview", "ci", "repos", "messages", "tasks"]);
  });
  test("a hidden tab is still named in More", () => {
    m.activityHidden.value = ["messages"];
    expect(keys()).not.toContain("messages");
    expect(more()).toContain("messages");
  });
  test("a page opened by an old link or a stored place is one of its tabs, a task under Tasks", () => {
    for (const kind of ["overview", "repos", "ci", "messages", "tasks", "task", "ext"]) expect(m.inOverview({ kind })).toBe(true);
    for (const kind of ["session", "workspace", "settings", "history"]) expect(m.inOverview({ kind })).toBe(false);
    m.activate("ext:git:git");
    expect(store.view).toEqual({ kind: "ext", key: "ext:git:git" });
    expect(m.isActive("ext:git:git")).toBe(true);
    m.activate("overview");
    expect(store.view).toEqual({ kind: "overview" });
    store.view = { kind: "task" };
    expect(m.isActive("tasks")).toBe(true);
  });
});
