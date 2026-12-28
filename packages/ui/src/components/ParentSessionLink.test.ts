import { describe, expect, it, vi } from "vitest";
import ParentSessionLink from "./ParentSessionLink.vue";
import { render } from "./render";

vi.mock("@/stores/maalem", () => ({ useMaalem: () => ({ sessions: [{ id: "p1", title: "Plan the release" }], sessionLabel: (id: string) => `Session ${id}`, select: vi.fn() }) }));

describe("ParentSessionLink", () => {
  it("names the session that started this one, as a link while it is listed", async () => {
    const html = await render(ParentSessionLink, { parentId: "p1" });
    expect(html).toContain("Sous-session de « Plan the release »");
    expect(html).toContain("<button");
  });
  it("a parent that is gone is still named, without a link", async () => {
    const html = await render(ParentSessionLink, { parentId: "gone" });
    expect(html).toContain("Sous-session de « Session gone »");
    expect(html).not.toContain("<button");
  });
});
