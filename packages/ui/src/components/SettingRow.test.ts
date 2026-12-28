import { CORE_SETTINGS } from "@maalem/protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "./render";
import SettingRow from "./SettingRow.vue";

const store = vi.hoisted(() => ({
  workspace: { id: "w", name: "api" }, isAdmin: true, agents: [{ id: "claude-code", label: "Claude Code" }],
  settingsApp: {} as Record<string, unknown>, settingsUser: {} as Record<string, unknown>, settingsWs: {} as Record<string, Record<string, unknown>>,
}));
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));

const row = async (key: string, scope: "user" | "application" | "workspace") => (await render(SettingRow, { def: CORE_SETTINGS.find((d) => d.key === key)!, scope })).replaceAll("&#39;", "'");
beforeEach(() => Object.assign(store, { isAdmin: true, settingsApp: {}, settingsUser: {}, settingsWs: {} }));

describe("a setting's row", () => {
  it("never writes its key on the page: a tooltip and the menu have it", async () => {
    const html = await row("agents.confinement", "workspace");
    expect(html).toContain('title="agents.confinement"');
    expect(html.replace(/<[^>]*>/g, "")).not.toContain("agents.confinement");
  });
  it("says where a value comes from only when somebody else set it", async () => {
    expect(await row("sessions.defaultMode", "workspace")).not.toContain("Vient de");
    store.settingsApp = { "sessions.defaultMode": "plan" };
    expect(await row("sessions.defaultMode", "workspace")).toContain("Vient de toute l'installation.");
    store.settingsWs = { w: { "sessions.defaultMode": "plan" } };
    const own = await row("sessions.defaultMode", "workspace");
    expect(own).not.toContain("Vient de");
    expect(own).toContain("Réglé ici");
  });
  it("tells a person that the workspace decides otherwise", async () => {
    store.settingsWs = { w: { "sessions.defaultAgent": "other" } };
    expect(await row("sessions.defaultAgent", "user")).toContain("Le workspace « api » en décide autrement.");
  });
  it("warns about a mode that acts without asking", async () => {
    expect(await row("sessions.defaultMode", "workspace")).not.toContain("text-amber-300");
    store.settingsApp = { "sessions.defaultMode": "auto" };
    expect(await row("sessions.defaultMode", "workspace")).toContain("text-amber-300");
  });
  it("draws a switch for a yes or no, no budget as an empty field, and nothing to change for a member", async () => {
    expect(await row("checks.runOnTurnEnd", "workspace")).toContain('role="switch"');
    expect(await row("budget.weekly.cost", "workspace")).toContain('placeholder="Aucun"');
    expect(await row("budget.weekly.cost", "workspace")).not.toMatch(/ disabled[ >]/);
    store.isAdmin = false;
    expect(await row("budget.weekly.cost", "workspace")).toMatch(/ disabled[ >]/);
  });
});
