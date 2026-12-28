import { expect, test } from "vitest";
import { imageCalls, viewableFiles, writtenFiles } from "./artifacts";

test("keeps the files that can be looked at", () => {
  expect(viewableFiles({ "src/a.ts": "M", "out/shot.PNG": "A", "doc/r.md": "M" })).toEqual([{ path: "doc/r.md", image: false }, { path: "out/shot.PNG", image: true }]);
});
test("finds the calls with pictures, inside subagents too", () => {
  const tool = (id: string, images: number, children: unknown[] = []) => ({ kind: "tool", id, title: id, images, children });
  expect(imageCalls([tool("a", 0, [tool("b", 1)]), tool("c", 2)] as never).map((c) => c.id)).toEqual(["b", "c"]);
});
test("a document that landed is still one the session wrote", () => {
  const turn = (files: object[]) => ({ seq: 1, ts: 0, kind: "turn_changes", data: { parts: [{ mount: "app", from: "a", to: "b", files }] } });
  const events = [turn([{ path: "docs/PLAN.md", status: "A" }, { path: "theirs.md", status: "A", incoming: true }, { path: "gone.md", status: "A" }]), turn([{ path: "old.md", status: "D" }])];
  expect(writtenFiles({ "now.md": "M" }, events, ["docs/PLAN.md", "theirs.md", "now.md", "old.md"], false)).toEqual({ "now.md": "M", "docs/PLAN.md": "A" });
  expect(writtenFiles({}, events, ["app/docs/PLAN.md"], true)).toEqual({ "app/docs/PLAN.md": "A" }); // several repositories
});
