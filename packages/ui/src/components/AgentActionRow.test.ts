import { describe, expect, it, vi } from "vitest";
import AgentActionRow from "./AgentActionRow.vue";
import { render } from "./render";

vi.mock("@/stores/maalem", () => ({ useMaalem: () => ({ selectedId: "me", decideHandoff: vi.fn(), contracts: {}, pendingHandoffs: [
  { id: "h1", kind: "action", from: "me", text: JSON.stringify({ action: "pr_merge", followed: "u", number: 7, why: ["branch"] }), summary: "English", status: "pending", createdAt: 1 },
  { id: "h2", kind: "action", from: "me", text: "{}", summary: "English", status: "pending", createdAt: 1 },
], sessions: [{ id: "c1" }], sessionLabel: (id: string) => `Session ${id}`, userName: (id: string) => `name of ${id}`, select: vi.fn() }) }));

describe("AgentActionRow", () => {
  it("says what the agent did, waits for, or failed, naming the other session and who approved", async () => {
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "1", role: "held", action: "close", session: "c1" } })).toContain("Attend votre accord : fermer « Session c1 »");
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "2", role: "done", action: "stop", session: "c1", approvedBy: "u2" } })).toContain("Approuvé par name of u2 : arrêter le tour de « Session c1 »");
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "3", role: "failed", action: "pr_merge", session: "c1", message: "checks are not green" } })).toContain("N&#39;a pas pu fusionner la pull request de « Session c1 » : checks are not green");
  });
  it("lets the person answer while the request waits, in Maalem's own words for a merge it asks about", async () => {
    const held = (id: string) => render(AgentActionRow, { item: { kind: "agentAction", key: "8", role: "held", id, action: "pr_merge", session: "me" } });
    const merge = await held("h1");
    expect(merge).toContain("CI réussie : fusionner la pull request #7 ? Elle attend votre accord : elle ne vient pas de la branche de la session.");
    expect(merge).toContain("Fusionner");
    expect(await held("h2")).toContain("Approuver");
    expect(await held("gone")).not.toContain("<button");
  });
  it("says what was refused, and names an action it does not know without breaking", async () => {
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "6", role: "refused", action: "prompt", session: "c1" } })).toContain("Refusé : écrire à « Session c1 »");
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "7", role: "done", action: "teleport" as never, session: "c1" } })).toContain("A fait : agir sur « Session c1 »");
  });
  it("on a sub-session, says which session started it and for whom; a session still here can be opened", async () => {
    const html = await render(AgentActionRow, { item: { kind: "agentAction", key: "4", role: "spawnedBy", session: "c1", onBehalfOf: "u1" } });
    expect(html).toContain("Sous-session démarrée par « Session c1 », pour name of u1");
    expect(html).toContain("Ouvrir");
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "5", role: "spawned", session: "gone" } })).not.toContain("Ouvrir");
  });
});
