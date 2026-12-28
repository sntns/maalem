import { describe, expect, it, vi } from "vitest";
import type { HandoffInfo } from "@maalem/protocol";
import HandoffCard from "./HandoffCard.vue";
import { render } from "./render";

vi.mock("@/stores/maalem", () => ({ useMaalem: () => ({ contracts: {}, sessionLabel: (id: string) => `session ${id}`, userName: (id: string) => id, decideHandoff: vi.fn() }) }));

const handoff = (o: Partial<HandoffInfo>) => ({ id: "h", kind: "message", from: "a", to: "b", text: "hello", summary: "", status: "pending", createdAt: 1, ...o }) as HandoffInfo;

describe("HandoffCard", () => {
  it("names a message as a message, and offers to edit it", async () => {
    const html = await render(HandoffCard, { handoff: handoff({}) });
    expect(html).toContain("Message");
    expect(html).toContain("Modifier");
  });
  it("names an agent's request as such, not as a message, and offers no edit (it runs as it is)", async () => {
    const html = await render(HandoffCard, { handoff: handoff({ kind: "action", to: undefined, text: "{}", summary: "archive session b" }) });
    expect(html).toContain("Demande d&#39;un agent");
    expect(html).not.toContain(">Message<");
    expect(html).toContain("archive session b");
    expect(html).not.toContain("Modifier");
  });
  it("says what came of an approved agent request", async () => {
    expect(await render(HandoffCard, { handoff: handoff({ kind: "action", status: "approved", outcome: "executed", result: "Archived c1" }) })).toContain("Exécutée : Archived c1");
    expect(await render(HandoffCard, { handoff: handoff({ kind: "action", status: "approved", outcome: "failed", result: "checks are not green" }) })).toContain("Échec : checks are not green");
  });
});
