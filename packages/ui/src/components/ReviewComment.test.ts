import { describe, expect, it, vi } from "vitest";
import type { ReviewComment as Comment } from "@maalem/protocol";
import ReviewComment from "./ReviewComment.vue";
import { render } from "./render";

vi.mock("@/stores/maalem", () => ({ useMaalem: () => ({ userName: (id: string) => `name of ${id}`, setCommentStatus: vi.fn(), removeComment: vi.fn() }) }));

const comment = (o: Partial<Comment>) => ({ id: "c", path: "src/a.ts", side: "new", line: 3, lineText: "  const x = 1", text: "Rename this", status: "open", author: "u1", ...o }) as Comment;
const titles = (html: string) => [...html.matchAll(/title="([^"]*)"/g)].map((m) => m[1]);

describe("ReviewComment", () => {
  it("shows who wrote it, what, and what can be done with an open one", async () => {
    const html = await render(ReviewComment, { comment: comment({}) });
    expect(html).toContain("name of u1");
    expect(html).toContain("Rename this");
    expect(titles(html)).toEqual(["Marquer comme résolu", "Supprimer"]);
  });
  it("asks to accept or dismiss a proposed one, and to reopen a resolved one", async () => {
    expect(titles(await render(ReviewComment, { comment: comment({ status: "proposed" }) }))).toHaveLength(3);
    expect((await render(ReviewComment, { comment: comment({ status: "resolved" }) })).toLowerCase()).toContain("rouvrir");
  });
  it("says which line an orphan was about", async () => {
    expect(await render(ReviewComment, { comment: comment({}), orphan: true })).toContain("src/a.ts:3 · const x = 1");
    expect(await render(ReviewComment, { comment: comment({}) })).not.toContain("src/a.ts:3");
  });
});
