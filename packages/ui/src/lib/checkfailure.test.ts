import { describe, expect, it } from "vitest";
import { FAILURE_OUTPUT } from "@maalem/protocol";
import { checkFailurePrompt } from "./checkfailure";

const r = { name: "tests", command: "bun test", mount: "app", status: "failed" as const, exitCode: 1 };

describe("checkFailurePrompt", () => {
  it("names the check, where and how it failed", () => {
    const p = checkFailurePrompt(r);
    for (const part of ["tests", "bun test", "app", "exit 1"]) expect(p).toContain(part);
    expect(p).not.toContain("```");
  });
  it("quotes only the end of a long output, in a fence the output cannot close", () => {
    const p = checkFailurePrompt({ ...r, output: `start-marker ${"x".repeat(FAILURE_OUTPUT)}\n\`\`\`\nlast line` });
    expect(p).not.toContain("start-marker");
    expect(p).toContain("````\n");
    expect(p.endsWith("last line\n````")).toBe(true);
  });
});
