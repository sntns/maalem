import { expect, it, vi } from "vitest";
import LinkNotice from "./LinkNotice.vue";
import { render } from "./render";

const store = vi.hoisted(() => ({ linkHealth: { state: "ok" } as { state: string }, currentDaemon: "d1", relay: undefined as unknown }));
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));

it("says nothing while the connection is fine, then one sentence", async () => {
  expect(await render(LinkNotice)).not.toContain("status");
  store.linkHealth = { state: "slow" };
  expect(await render(LinkNotice)).toContain("Connexion lente");
  store.linkHealth = { state: "offline" };
  expect(await render(LinkNotice)).toContain("Connexion perdue");
});

it("names the machine when the hosted service says it is not there", async () => {
  store.linkHealth = { state: "offline" };
  store.relay = { daemons: [{ id: "d1", name: "odm", online: false }] };
  const html = await render(LinkNotice);
  expect(html).toContain("odm ne répond pas");
  expect(html).not.toContain("Connexion perdue");
});
