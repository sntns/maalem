import type { MissingFolder } from "@maalem/protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";
import MissingFolders from "./MissingFolders.vue";
import MissingRepos from "./MissingRepos.vue";
import { render } from "./render";

const store = reactive<Record<string, unknown>>({});
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; Object.assign(store, { isAdmin: true, me: { id: "ana" }, wsRepos: [] }); });
const folder = (why: MissingFolder["why"], at?: string): MissingFolder => ({ name: "api", repoId: "r", dir: "/w/s1", branch: "maalem/s1", why, ...(at ? { at } : {}) });
const shown = async (...missing: MissingFolder[]) => (await render(MissingFolders, { session: { id: "s1", createdBy: "ana" }, missing })).replaceAll("&#39;", "'");

describe("a session whose folders are gone", () => {
  it("is offered its folder again when its branch is there, with what is lost", async () => {
    const html = await shown(folder("worktree"));
    for (const words of ["ne peut pas reprendre", "maalem/s1", "Ce qui n'avait pas été commité", "Recréer et reprendre"]) expect(html).toContain(words);
    expect(html).not.toContain("Réessayer");
  });
  it("leads an admin to the repository that is gone, and tells a member who can", async () => {
    const gone = folder("repository", "/old/api");
    expect(await shown(gone)).toContain("/old/api");
    expect(await shown(gone)).toContain("Retrouver les dossiers");
    store.isAdmin = false;
    const html = await shown(gone);
    expect(html).not.toContain("Retrouver les dossiers");
    expect(html).toContain("Un administrateur");
  });
  it("says what to do by hand when its branch is missing or taken, and offers to try again", async () => {
    for (const f of [folder("branch"), folder("elsewhere", "/w/other")]) {
      const html = await shown(f);
      expect(html).toContain("Réessayer");
      expect(html).not.toContain("Recréer");
    }
  });
  it("is not someone else's to make again", async () => {
    Object.assign(store, { isAdmin: false, me: { id: "bob" } });
    expect(await shown(folder("worktree"))).not.toContain("Recréer et reprendre");
  });
});

describe("repositories whose folder is gone", () => {
  it("are named once for the workspace, and nothing is said when all are there", async () => {
    store.wsRepos = [{ id: "a", name: "api" }];
    expect(await render(MissingRepos)).not.toContain("role=");
    store.wsRepos = [{ id: "a", name: "api", missing: true }, { id: "b", name: "web", missing: true }, { id: "c", name: "ok" }];
    const html = await render(MissingRepos);
    expect(html).toContain("Les dossiers de api, web sont introuvables");
    expect(html).toContain("Retrouver les dossiers");
  });
});
