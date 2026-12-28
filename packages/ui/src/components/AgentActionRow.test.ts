import { describe, expect, it, vi } from "vitest";
import AgentActionRow from "./AgentActionRow.vue";
import { render } from "./render";

vi.mock("@/stores/maalem", () => ({ useMaalem: () => ({ sessions: [{ id: "c1" }], sessionLabel: (id: string) => `Session ${id}`, userName: (id: string) => `name of ${id}`, select: vi.fn() }) }));

describe("AgentActionRow", () => {
  it("says what the agent did, waits for, or failed, naming the other session and who approved", async () => {
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "1", role: "held", action: "close", session: "c1" } })).toContain("Attend votre accord : fermer « Session c1 »");
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "2", role: "done", action: "stop", session: "c1", approvedBy: "u2" } })).toContain("Approuvé par name of u2 : arrêter le tour de « Session c1 »");
    expect(await render(AgentActionRow, { item: { kind: "agentAction", key: "3", role: "failed", action: "pr_merge", session: "c1", message: "checks are not green" } })).toContain("N&#39;a pas pu fusionner la pull request de « Session c1 » : checks are not green");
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
