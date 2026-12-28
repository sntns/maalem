import { describe, expect, it, vi } from "vitest";
import { wizardOpen } from "@/lib/onboarding";
import PageContent from "./PageContent.vue";
import { render } from "./render";

const store = vi.hoisted(() => ({ view: { kind: "session" } as Record<string, unknown>, workspacesLoaded: true, workspaces: [{ id: "w" }] as unknown[], connected: true }));
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
vi.mock("@/extensions/host", () => ({ activityItems: { value: [] } }));
// the pages themselves are not what is tested here: each stands for its name
const page = vi.hoisted(() => (name: string) => ({ default: { render: () => `page:${name}` } }));
vi.mock("./AgentHistory.vue", () => page("history"));
vi.mock("./AuditView.vue", () => page("audit"));
vi.mock("./ExternalSession.vue", () => page("external"));
vi.mock("./GettingStarted.vue", () => page("help"));
// the shared frame stands for the page it holds: its title tells which
vi.mock("./PageShell.vue", () => ({ default: { props: ["title"], render() { return `page:shell ${(this as unknown as { title: string }).title}`; } } }));
vi.mock("./RaceView.vue", () => page("race"));
vi.mock("./SettingsView.vue", () => page("settings"));
vi.mock("./MessagesPanel.vue", () => page("messages"));
vi.mock("./TaskList.vue", () => page("tasks"));
vi.mock("./TaskView.vue", () => page("task"));
vi.mock("./TeamView.vue", () => page("team"));
vi.mock("./UsageView.vue", () => page("usage"));
vi.mock("./WorkspaceGate.vue", () => page("gate"));
vi.mock("./WorkspaceView.vue", () => page("workspace"));

const shown = async (view: Record<string, unknown>) => {
  store.view = view;
  return (await render(PageContent)).match(/page:\w+/)?.[0];
};

describe("PageContent", () => {
  it("draws the page of each view", async () => {
    for (const kind of ["settings", "history", "external", "workspace", "task", "usage", "team", "race", "audit"]) expect(await shown({ kind })).toBe(`page:${kind}`);
  });
  it("draws the help and the workspace's lists in the shared frame, under their own title", async () => {
    for (const [kind, title] of [["help", "Premiers pas"], ["messages", "Messages"], ["tasks", "Tâches"]] as const) {
      store.view = { kind };
      expect(await render(PageContent)).toContain(`page:shell ${title}`);
    }
  });
  it("draws the gate while there is no workspace to show, except for the settings", async () => {
    store.workspaces = [];
    expect(await shown({ kind: "usage" })).toBe("page:gate");
    expect(await shown({ kind: "settings" })).toBe("page:settings");
    store.workspaces = [{ id: "w" }];
    wizardOpen.value = true;
    expect(await shown({ kind: "usage" })).toBe("page:gate");
    wizardOpen.value = false;
  });
});
