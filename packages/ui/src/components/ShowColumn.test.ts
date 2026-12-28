import { beforeEach, expect, it, vi } from "vitest";
import ShowColumn from "./ShowColumn.vue";
import { render } from "./render";

const base = { view: { kind: "session" }, selectedId: "a", attention: [] as unknown[], elsewhere: [] as unknown[] };
const store = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
vi.mock("@/lib/activity", () => ({ toggleNav: () => {} }));
beforeEach(() => void Object.assign(store, base));

const WAITS = "Quelque chose vous attend ailleurs";

it("says that something waits elsewhere, with a still dot and in words", async () => {
  expect(await render(ShowColumn)).not.toContain(WAITS);
  store.attention = [{ sessionId: "b", kind: "approval" }];
  const html = await render(ShowColumn);
  expect(html).toMatch(new RegExp(`aria-label="[^"]*${WAITS}`));
  expect(html).toContain("bg-amber-400");
  expect(html).not.toContain("animate-");
});
it("not for the session on screen, nor for a turn that only ended", async () => {
  store.attention = [{ sessionId: "a", kind: "approval" }, { sessionId: "b", kind: "done" }];
  store.elsewhere = [{ sessionId: "c", kind: "done" }];
  expect(await render(ShowColumn)).not.toContain(WAITS);
  store.view = { kind: "tasks" }; // the selected session is not on screen then
  expect(await render(ShowColumn)).toContain(WAITS);
  store.attention = [];
  store.elsewhere = [{ sessionId: "c", kind: "error" }];
  expect(await render(ShowColumn)).toContain(WAITS);
});
