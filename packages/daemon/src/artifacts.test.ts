import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { captureArtifact, dropArtifacts, readArtifact, toolOutput } from "./artifacts.js";

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "maalem-art-"));

describe("published pages", () => {
  const dataDir = tmp();
  const tree = tmp();
  writeFileSync(path.join(tree, "page.html"), "<title>Report</title><p>hi</p>");
  const take = (file: string, more: { title?: string } = {}) => captureArtifact({ dataDir, session: "s1", toolCallId: `call ${file}`, file, mounts: [tree], ...more });

  test("a copy is kept, named by its title, and dropped with the session", () => {
    const got = take("page.html")!;
    expect(got).toMatchObject({ type: "html", title: "Report" });
    writeFileSync(path.join(tree, "page.html"), "changed since");
    expect(readArtifact(dataDir, "s1", got.id)!.content).toContain("<p>hi</p>");
    expect(readArtifact(dataDir, "s1", "../../owner")).toBeUndefined();
    dropArtifacts(dataDir, "s1");
    expect(readArtifact(dataDir, "s1", got.id)).toBeUndefined();
  });

  test("only documents, and never Maalem's own data or a file outside the worktree and temporary folders", () => {
    writeFileSync(path.join(tree, "key.pem"), "secret");
    expect(take("key.pem")).toBeUndefined();
    mkdirSync(path.join(dataDir, "notes"));
    writeFileSync(path.join(dataDir, "notes", "a.md"), "private");
    expect(take(path.join(dataDir, "notes", "a.md"))).toBeUndefined();
    symlinkSync(path.join(dataDir, "notes", "a.md"), path.join(tmp(), "link.md"));
    expect(take(import.meta.dir + "/../../../README.md")).toBeUndefined();
  });

  test("reads what a tool answered", () => {
    expect(toolOutput({ content: [{ type: "content", content: { type: "text", text: "at https://claude.ai/x" } }] })).toContain("claude.ai/x");
    expect(toolOutput({ rawOutput: { url: "u" } })).toContain('"url"');
  });
});
