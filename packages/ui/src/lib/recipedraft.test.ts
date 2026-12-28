import { describe, expect, it } from "vitest";
import type { Recipe } from "@maalem/protocol";
import { draftOf, recipeOfDraft } from "./recipedraft";

describe("recipe draft", () => {
  it("gives back what a recipe holds, trigger included", () => {
    const r: Recipe = { id: "r", workspaceId: "w", name: "Nightly", prompt: "Look.", createdAt: 1, trigger: { kind: "schedule", time: "07:30", day: 0 } };
    expect(recipeOfDraft(draftOf(r))).toEqual({ name: "Nightly", prompt: "Look.", trigger: { kind: "schedule", time: "07:30", day: 0 } });
  });
  it("leaves out what is empty", () => {
    expect(recipeOfDraft({ ...draftOf(), name: " x ", trigger: "issue", label: " agent " })).toEqual({ name: "x", trigger: { kind: "issue", label: "agent" } });
  });
});
