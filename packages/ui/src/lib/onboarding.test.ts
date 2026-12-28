import { describe, expect, test, vi } from "vitest";
import { nextTick, ref } from "vue";
import { dismissOnceCreated, nextStep, stepsOf, wizardDismissed, wizardOpen } from "./onboarding";

describe("the wizard's last step", () => {
  test("it steps aside for the new-session view and counts as done only once a session is started", async () => {
    const stored = new Map<string, string>(); // the node test environment has no localStorage
    vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
    wizardDismissed.value = false;
    wizardOpen.value = true;
    const created = ref<string | null>("older");
    dismissOnceCreated(() => created.value);
    expect(wizardOpen.value).toBe(false);
    await nextTick();
    expect(wizardDismissed.value).toBe(false); // opening the view, or a session started before, is not finishing
    created.value = "new";
    await nextTick();
    expect(wizardDismissed.value).toBe(true);
    expect(stored.get("maalem.onboarding.done")).toBe("1");
    vi.unstubAllGlobals();
  });
});

const none = { agentTested: false, workspace: false, repo: false, session: false };
describe("first steps", () => {
  test("the steps come in order and the next one is the first undone", () => {
    expect(stepsOf(none).map((s) => s.id)).toEqual(["agent", "workspace", "repo", "session"]);
    expect(nextStep(none)?.id).toBe("agent");
    expect(nextStep({ ...none, agentTested: true })?.id).toBe("workspace");
    expect(nextStep({ agentTested: true, workspace: true, repo: false, session: false })?.id).toBe("repo");
  });
  test("a step done later does not skip an earlier one", () => {
    expect(nextStep({ ...none, repo: true })?.id).toBe("agent");
  });
  test("nothing is left when everything is done", () => {
    expect(nextStep({ agentTested: true, workspace: true, repo: true, session: true })).toBeNull();
  });
});
