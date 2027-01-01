import { expect, it, vi } from "vitest";
import LinkNotice from "./LinkNotice.vue";
import { render } from "./render";

const store = vi.hoisted(() => ({ linkHealth: { state: "ok" } as { state: string } }));
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));

it("says nothing while the connection is fine, then one sentence", async () => {
  expect(await render(LinkNotice)).not.toContain("status");
  store.linkHealth = { state: "slow" };
  expect(await render(LinkNotice)).toContain("Connexion lente");
  store.linkHealth = { state: "offline" };
  expect(await render(LinkNotice)).toContain("Connexion perdue");
});
