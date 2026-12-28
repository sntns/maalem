import { describe, expect, it } from "vitest";
import type { ToolItem } from "@/lib/toolview";
import { render } from "./render";
import ToolRow from "./ToolRow.vue";

const tool = (o: object) => ({ kind: "tool", key: "1", id: "1", title: "t", toolKind: "execute", status: "completed", diffs: [], children: [], output: "", ...o }) as unknown as ToolItem;
const marks = async (o: object) => {
  const html = await render(ToolRow, { tool: tool(o), roots: [] });
  return [...html.matchAll(/<svg[^>]*class="([^"]*)"/g)].map((m) => m[1]!.split(/\s+/)).slice(0, 2);
};

describe("ToolRow", () => {
  it("shows one mark: the tool's at rest, the chevron only when pointed at", async () => {
    const [icon, chevron] = await marks({ input: { command: "ls" }, output: "a" });
    expect(icon).not.toContain("hidden");
    expect(icon).toContain("group-hover/tool:hidden");
    expect(chevron).toContain("hidden");
  });
  it("shows the chevron alone, turned down, when open", async () => {
    const [icon, chevron] = await marks({ toolKind: "edit", diffs: [{ path: "a", oldText: "x", newText: "y" }] });
    expect(icon).toContain("hidden");
    expect(chevron).toContain("rotate-90");
    expect(chevron).not.toContain("hidden");
  });
  it("has nothing to unfold without details", async () => {
    const [icon, ...rest] = await marks({ toolKind: "read" });
    expect(icon).not.toContain("group-hover/tool:hidden");
    expect(rest).toEqual([]);
  });
});
