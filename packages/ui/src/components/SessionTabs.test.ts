import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";
import SessionTabs from "./SessionTabs.vue";
import { render } from "./render";

vi.hoisted(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} }));
const store = reactive<Record<string, unknown>>({});
const editor = reactive<{ shownTab: unknown; view: object }>({ shownTab: null, view: { maximized: false } });
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
vi.mock("@/stores/editor", () => ({ useEditor: () => editor }));
vi.mock("@/extensions/host", () => ({ previewTabs: { value: [{ ext: "vm", id: "vm", label: "QEMU", order: 40, adminOnly: true }, { ext: "maps", id: "maps", label: "Maps", order: 90, adminOnly: false }] }, activityItems: { value: [] } }));

const base = () => ({
  view: { kind: "session" }, selectedId: "a", selected: { id: "a", mounts: [] }, isAdmin: true, events: {}, diffs: {}, changedFiles: {}, transcript: [], previewStates: {}, wsSessions: [], wsChecks: [{ id: "c" }],
  unseenTurns: [], checkStateOf: () => ({ is: "none" }), setting: () => "",
});
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  Object.assign(store, base());
  editor.shownTab = null;
});
const row = async () => [...(await render(SessionTabs)).matchAll(/data-view="([^"]+)"/g)].map((m) => m[1]);
const PROOF = ["review", "files", "checks", "delivery"];

describe("the row of tabs of a session", () => {
  it("starts with the code and what judges it, and only that while the workspace chose none", async () => {
    expect(await row()).toEqual(PROOF);
  });
  it("shows the workspace's choice and names the others in More", async () => {
    store.setting = () => "api";
    expect(await row()).toEqual([...PROOF, "preview:api"]);
    expect(await render(SessionTabs)).toMatch(/data-more/);
  });
  it("holds the pane's buttons, and only while it is open", async () => {
    expect(await render(SessionTabs)).not.toContain("Fermer le panneau");
    editor.shownTab = { kind: "panel", panel: "checks", id: "p" };
    expect(await render(SessionTabs)).toContain("Fermer le panneau");
  });
  it("does not change with what runs, only its states do", async () => {
    store.setting = () => "web,services";
    const before = await row();
    store.previewStates = { a: { hidden: ["web"], shown: [], useful: ["services"], running: 3 } };
    store.unseenTurns = [{}, {}];
    store.checkStateOf = () => ({ is: "failed", count: 1 });
    expect(await row()).toEqual(before);
    const html = await render(SessionTabs);
    for (const said of ["3 en marche", "2 à relire", "1 échec"]) expect(html).toContain(said);
  });
  it("adds the view this session's agent asked for", async () => {
    store.setting = () => "web";
    store.events = { a: [{ seq: 1, ts: 1, kind: "preview", data: { panel: "ext:vm:vm", action: "show" } }] };
    expect(await row()).toEqual([...PROOF, "preview:web", "preview:ext:vm:vm"]);
    store.selectedId = "b";
    expect(await row()).toEqual([...PROOF, "preview:web"]);
  });
  it("does not show a member what the daemon refuses them, even asked by the agent", async () => {
    store.isAdmin = false;
    store.events = { a: [{ seq: 1, ts: 1, kind: "preview", data: { panel: "ext:vm:vm", action: "show" } }] };
    const html = await render(SessionTabs);
    expect(html).not.toContain("QEMU");
    expect(html).toContain("Maps");
  });
  it("marks the tab the pane shows; an open file is under Files; none while the pane is closed", async () => {
    expect(await render(SessionTabs)).not.toContain('aria-selected="true"');
    const active = async () => (await render(SessionTabs)).match(/data-view="([^"]+)" aria-selected="true"/)?.[1];
    editor.shownTab = { id: "panel:checks", kind: "panel", panel: "checks" };
    expect(await active()).toBe("checks");
    editor.shownTab = { id: "file:x", kind: "file", scope: "session", owner: "a", path: "x.ts" };
    expect(await active()).toBe("files");
  });
  it("a reviewer's session delivers nothing", async () => {
    store.selected = { id: "a", mounts: [], reviewOf: "z" };
    expect(await row()).not.toContain("delivery");
  });
});
