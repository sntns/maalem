import { describe, expect, test } from "vitest";
import { windowChoices } from "./newwindow";

const a = { id: "a", name: "manta" }, b = { id: "b", name: "maalem" };

describe("the workspaces offered for a new window", () => {
  test("every workspace but the one on screen", () => {
    expect(windowChoices({ workspaces: [a, b], workspace: b })).toEqual([{ id: "a", name: "manta" }]);
    expect(windowChoices({ workspaces: [b], workspace: b })).toEqual([]);
  });
  test("those of the other daemons that can be reached, named", () => {
    const daemons = [
      { id: "here", name: "Mac", online: true, workspaces: [a, b] },
      { id: "there", name: "Linux", online: true, workspaces: [b] },
      { id: "off", name: "Old", online: false, workspaces: [a] },
    ];
    expect(windowChoices({ workspaces: [a, b], workspace: b, currentDaemon: "here", relay: { daemons } })).toEqual([
      { id: "a", name: "manta", daemon: "here" },
      { id: "b", name: "maalem", daemon: "there", on: "Linux" },
    ]);
  });
});
