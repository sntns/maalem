import { describe, expect, it } from "vitest";
import { framed, publishedPages } from "./artifactframe";

const ev = (seq: number, id: string, url: string) => ({ seq, ts: seq, kind: "artifact", data: { id, type: "html", title: id, url } });

describe("published pages", () => {
  it("puts the policy before anything the agent wrote", () => {
    const doc = framed("<script>x</script>");
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<script>"));
    expect(doc).toContain("default-src 'none'");
    expect(doc).not.toContain("connect-src");
  });
  it("lists the newest first, one per address", () => {
    expect(publishedPages([ev(1, "a", "u1"), ev(2, "b", "u2"), ev(3, "c", "u1")]).map((p) => p.id)).toEqual(["c", "b"]);
  });
});
