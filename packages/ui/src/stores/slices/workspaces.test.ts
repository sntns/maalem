import { describe, expect, test } from "vitest";
import type { ClientMessage, RepoInfo, WorkspaceInfo } from "@maalem/protocol";
import { createWorkspaces, replacementFor } from "./workspaces";

const ws = (id: string, name: string, repoIds: string[] = []) => ({ id, name, repoIds }) as unknown as WorkspaceInfo;

describe("workspaces slice", () => {
  test("the window's workspace wins, else the first one", () => {
    const w = createWorkspaces({ send: () => {}, initial: "b" });
    expect(w.workspacesLoaded.value).toBe(false);
    w.setWorkspaces([ws("a", "A"), ws("b", "B")]);
    expect(w.workspacesLoaded.value).toBe(true);
    expect(w.workspace.value?.id).toBe("b");
    w.workspaceId.value = "gone";
    expect(w.workspace.value?.id).toBe("a");
  });
  test("a workspace this page asked for is reported once, when it arrives", () => {
    const sent: ClientMessage[] = [];
    const w = createWorkspaces({ send: (m) => sent.push(m) });
    expect(w.setWorkspaces([ws("a", "A")])).toBeUndefined();
    w.createWorkspace("New");
    expect(sent).toEqual([{ t: "workspace_create", name: "New" }]);
    expect(w.setWorkspaces([ws("a", "A")])).toBeUndefined();
    expect(w.setWorkspaces([ws("a", "A"), ws("n", "New")])?.id).toBe("n");
    expect(w.setWorkspaces([ws("a", "A"), ws("n", "New")])).toBeUndefined();
  });
  test("the repositories of the workspace, in its order, without unknown ones", () => {
    const w = createWorkspaces({ send: () => {}, initial: "a" });
    w.repos.value = [{ id: "r1" }, { id: "r2" }] as unknown as RepoInfo[];
    w.setWorkspaces([ws("a", "A", ["r2", "zz", "r1"])]);
    expect(w.wsRepos.value.map((r) => r.id)).toEqual(["r2", "r1"]);
  });
  test("a window whose workspace was deleted takes one that has no window, else the first", () => {
    const list = [ws("a", "A"), ws("b", "B"), ws("c", "C")];
    expect(replacementFor(list, (id) => id === "a")?.id).toBe("b");
    expect(replacementFor(list, () => true)?.id).toBe("a");
    expect(replacementFor([], () => false)).toBeUndefined();
  });
});
