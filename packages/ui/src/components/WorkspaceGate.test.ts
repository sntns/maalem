import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";
import { render } from "./render";
import WorkspaceGate from "./WorkspaceGate.vue";

vi.hoisted(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} }));
const store = reactive<Record<string, unknown>>({});
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
vi.mock("./Onboarding.vue", () => ({ default: { render: () => null } }));
vi.mock("./WorkspaceWelcome.vue", () => ({ default: { render: () => "welcome" } }));
const daemons = (on: boolean) => [{ id: "a", name: "old-mac", online: on, lastSeen: Date.now() - 600_000, workspaces: [] }, { id: "b", name: "server", online: true, workspaces: [{ id: "w", name: "shop" }] }];
beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; Object.assign(store, { connected: false, workspacesLoaded: false, currentDaemon: "a", relay: { daemons: daemons(false) } }); });

describe("what stands where a workspace would be", () => {
  it("names the machine that is off and offers the one that answers, instead of turning for ever", async () => {
    const html = (await render(WorkspaceGate)).replaceAll("&#39;", "'");
    expect(html).toContain("old-mac ne répond pas");
    expect(html).toContain("Dernier signe de vie : il y a 10 min");
    expect(html).toContain('aria-label="Ouvrir server"');
    expect(html).toContain("shop");
    for (const words of ["Réessayer", "Toutes mes machines"]) expect(html).toContain(words);
    expect(html).not.toContain("Connexion à la machine");
  });
  it("still says it is connecting to a machine that is there", async () => {
    store.relay = { daemons: daemons(true) };
    const html = await render(WorkspaceGate);
    expect(html).toContain("Connexion à la machine");
    expect(html).not.toContain("ne répond pas");
  });
});
