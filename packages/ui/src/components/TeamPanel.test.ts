import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "./render";
import TeamPanel from "./TeamPanel.vue";

const ana = { id: "a", name: "Ana", role: "admin", online: true };
const bob = { id: "b", name: "Bob", role: "member", email: "bob@example.test" };
const store = vi.hoisted(() => ({ me: { id: "a" }, isAdmin: true, users: [] as unknown[], issued: null as unknown, relay: null, wsSessions: [], events: {}, userName: (id: string) => id }));
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
const roles = (html: string) => html.match(/aria-label="Rôle: [^"]*"/g) ?? [];
beforeEach(() => Object.assign(store, { me: { id: "a" }, isAdmin: true, users: [ana, bob], issued: null }));

describe("the team", () => {
  it("lets an admin change the others' role, never their own", async () => {
    expect(roles(await render(TeamPanel))).toEqual(['aria-label="Rôle: Membre"']);
    store.users = [ana];
    expect(roles(await render(TeamPanel))).toEqual([]);
  });
  it("gives a member their own actions only, and no invitation", async () => {
    Object.assign(store, { me: { id: "b" }, isAdmin: false });
    const html = await render(TeamPanel);
    expect(roles(html)).toEqual([]);
    expect(html).not.toContain("Inviter");
    expect(html.match(/aria-label="Actions"/g)).toHaveLength(1);
  });
  it("shows a new token once, before anything else", async () => {
    vi.stubGlobal("location", { origin: "http://127.0.0.1:4317" });
    store.issued = { name: "Bob", token: "mlm_test" };
    const html = await render(TeamPanel);
    expect(html.indexOf("mlm_test")).toBeGreaterThan(0);
    expect(html.indexOf("mlm_test")).toBeLessThan(html.indexOf("Membres"));
  });
});
