import { describe, expect, it } from "vitest";
import { h } from "vue";
import { parseDiff } from "@/lib/diff";
import { render } from "./render";
import UnifiedDiff from "./UnifiedDiff.vue";

const files = parseDiff("diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -1,2 +1,2 @@\n kept\n-old\n+new\n");

describe("UnifiedDiff", () => {
  it("shows each file with its counts and its lines", async () => {
    const html = await render(UnifiedDiff, { files, tokens: () => undefined });
    expect(html).toContain("x.txt");
    expect(html).toContain("+1");
    expect(html).toContain("−1");
    for (const line of ["kept", "old", "new"]) expect(html).toContain(line);
  });
  it("lets the caller add to the gutter and after a line, told which file and line", async () => {
    type At = { path: string; line: { type: string; text: string } };
    const html = await render(UnifiedDiff, { files, tokens: () => undefined }, {
      gutter: ({ line }: At) => (line.type === "add" ? h("button", "comment here") : null),
      after: ({ path, line }: At) => (line.type === "del" ? h("p", `thread on ${path}: ${line.text}`) : null),
    });
    expect(html.match(/comment here/g)).toHaveLength(1);
    expect(html).toContain("thread on x.txt: old");
  });
});
