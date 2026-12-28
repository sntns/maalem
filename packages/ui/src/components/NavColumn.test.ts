import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";
import type { SessionSummary } from "@maalem/protocol";
import AccountMenu from "./AccountMenu.vue";
import NavColumn from "./NavColumn.vue";
import { render } from "./render";

// the layout is remembered: read as soon as its modules load
vi.hoisted(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} }));
const session = (id: string, o: Partial<SessionSummary> = {}) => ({ id, title: `Session ${id}`, state: "idle", mounts: [], pendingApprovals: 0, createdAt: 1, ...o }) as unknown as SessionSummary;
const base = () => ({
  connected: true, view: { kind: "session" } as { kind: string }, selectedId: "a", selected: {}, isAdmin: true, relay: null, withHistory: [],
  workspace: { id: "w", name: "work" }, workspaces: [{ id: "w", name: "work" }], wsSessions: [session("a"), session("b", { parentId: "a", state: "working" }), session("c")],
  attention: [], elsewhere: [], pendingHandoffs: [], unreadTurnsOf: (s: SessionSummary) => (s.id === "a" ? 4 : 0), countsOf: () => undefined, me: { id: "u", name: "Ana", email: "ana@example.test", role: "admin" },
});
const store = reactive<Record<string, unknown>>({});
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
vi.mock("@/stores/editor", () => ({ useEditor: () => ({ view: { maximized: false } }) }));
vi.mock("@/extensions/host", () => ({ activityItems: { value: [{ key: "ext:github:github", label: "Pull requests", icon: "git-pull-request" }] } }));
vi.mock("./AttentionList.vue", () => ({ default: { render: () => null } }));
vi.mock("./HostedService.vue", () => ({ default: { render: () => null } }));
beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; Object.assign(store, base()); });

const text = (html: string) => html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, "\n").split("\n").map((x) => x.trim()).filter(Boolean);

describe("the left column", () => {
  it("lists the workspace's pages in one list, then its sessions, then the account", async () => {
    const words = text(await render(NavColumn));
    const at = ["work", "Nouvelle session", "Rechercher", "Messages", "Tâches", "Pull requests", "Réglages du workspace", "Sessions", "Session a", "Session b", "Session c", "Ana"].map((w) => words.indexOf(w));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((x, y) => x - y));
  });
  it("indents a sub-session under its parent, tells the turns to review and keeps the states for screen readers", async () => {
    const html = await render(NavColumn);
    expect(html).toMatch(/padding-left:[^"]*"[^>]*title="Session b/);
    expect(html).not.toMatch(/padding-left:[^"]*"[^>]*title="Session a/);
    expect(html).toContain(">4</span>");
    expect(html).toMatch(/sr-only"> · travaille/);
  });
  it("nothing in it moves while a session works", async () => {
    expect(await render(NavColumn)).not.toMatch(/animate-/);
  });
});

describe("the account menu", () => {
  it("shows who one is, to change it, and the app's own pages", async () => {
    const words = text(await render(AccountMenu));
    expect(words).toEqual(expect.arrayContaining(["Ana", "ana@example.test", "Équipe", "Paramètres", "Se déconnecter"]));
    expect(words).not.toContain("Récupérer mes sessions"); // no agent keeps a history here
  });
});
