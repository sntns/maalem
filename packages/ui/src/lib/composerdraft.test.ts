import { beforeEach, describe, expect, it, vi } from "vitest";

const warn = vi.fn();
vi.mock("vue-sonner", () => ({ toast: { warning: (m: string) => warn(m) } }));

class FakeStorage {
  items = new Map<string, string>();
  full = false;
  get length() {
    return this.items.size;
  }
  key(i: number) {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.full) throw new DOMException("quota", "QuotaExceededError");
    this.items.set(k, v);
  }
  removeItem(k: string) {
    this.items.delete(k);
  }
}
let storage: FakeStorage;
beforeEach(() => {
  storage = new FakeStorage();
  vi.stubGlobal("localStorage", storage);
});

const { composerDraft, listWorkspace, PASTE_STORE_MAX, pruneDrafts, putDraft, serializeDraft, staleDraftKeys, storeDraft, takeDraft } = await import("./composerdraft");
const stored = (k: string) => storage.getItem(`maalem.composer.${k}`);

describe("taking a draft as it is sent", () => {
  it("clears memory and storage at once, before anything else runs, and puts it back when the message could not go", () => {
    const d = composerDraft("new:t1");
    d.text = "start [P1]";
    d.pastes = [{ id: 1, token: "[P1]", text: "big" }];
    storeDraft("new:t1", true);
    expect(stored("new:t1")).toContain("start");
    const taken = takeDraft("new:t1"); // synchronous: no await between the send and this
    expect(stored("new:t1")).toBeNull();
    expect(composerDraft("new:t1")).toMatchObject({ text: "", pastes: [] });
    putDraft("new:t1", taken);
    expect(composerDraft("new:t1").text).toBe("start [P1]");
    expect(JSON.parse(stored("new:t1")!).pastes).toHaveLength(1);
  });
});

describe("storage limits", () => {
  it("a full storage removes the older copy and warns once", () => {
    const d = composerDraft("s-full");
    d.text = "old";
    storeDraft("s-full", true);
    storage.full = true;
    d.text = "newer";
    storeDraft("s-full", true);
    d.text = "newest";
    storeDraft("s-full", true);
    expect(stored("s-full")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
  it("does not store a paste over the limit (it stays in memory)", () => {
    const huge = { id: 1, token: "[H]", text: "x".repeat(PASTE_STORE_MAX + 1) };
    const small = { id: 2, token: "[S]", text: "y" };
    expect(JSON.parse(serializeDraft({ text: "[H] [S]", pastes: [huge, small] })!).pastes).toEqual([small]);
  });
});

describe("drafts of deleted sessions", () => {
  it("drops only that workspace's session drafts its list no longer has, never a new-session draft", () => {
    const raw = (ws?: string) => JSON.stringify({ text: "x", pastes: [], ...(ws ? { ws } : {}) });
    const list: [string, string][] = [["gone", raw("w1")], ["kept", raw("w1")], ["other", raw("w2")], ["new:", raw("w1")], ["old", raw()]];
    expect(staleDraftKeys(list, "w1", new Set(["kept"]))).toEqual(["gone"]);
  });
  it("prunes storage, and only for a list that names one workspace", () => {
    storage.setItem("maalem.composer.gone", JSON.stringify({ text: "x", pastes: [], ws: "w1" }));
    storage.setItem("maalem.composer.kept", JSON.stringify({ text: "x", pastes: [], ws: "w1" }));
    pruneDrafts("w1", new Set(["kept"]));
    expect(stored("gone")).toBeNull();
    expect(stored("kept")).not.toBeNull();
    expect(listWorkspace([{ workspaceId: "w1" }, { workspaceId: "w1" }])).toBe("w1");
    expect(listWorkspace([{ workspaceId: "w1" }, { workspaceId: "w2" }])).toBeUndefined();
    expect(listWorkspace([])).toBeUndefined();
  });
});

it("spaces and empty lines are not a draft: neither stored nor given back", async () => {
  const { parseDraft, serializeDraft } = await import("./composerdraft");
  expect(serializeDraft({ text: "  \n\n ", pastes: [] })).toBeNull();
  expect(parseDraft(JSON.stringify({ text: "  \n\n ", pastes: [] }))).toBeUndefined();
  expect(parseDraft(JSON.stringify({ text: " a\n", pastes: [] }))?.text).toBe(" a\n");
});
