import type { CheckResult } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import { checksState } from "./checkstate";

const defs = [{ id: "types" }, { id: "tests" }];
const r = (checkId: string, status: CheckResult["status"], stale = false) => ({ checkId, status, stale }) as CheckResult;

describe("checksState", () => {
  it("has nothing to say in a workspace without checks", () => {
    expect(checksState([], [r("types", "failed")])).toBeUndefined();
  });
  it("counts the failures first, even while another one runs", () => {
    expect(checksState(defs, [r("types", "failed"), r("tests", "timeout")])).toEqual({ is: "failed", count: 2 });
    expect(checksState(defs, [r("types", "failed"), r("tests", "running")])).toEqual({ is: "failed", count: 1 });
  });
  it("says passed only when every check passed on the code as it is", () => {
    expect(checksState(defs, [r("types", "passed"), r("tests", "passed")])).toEqual({ is: "passed" });
    expect(checksState(defs, [r("types", "passed")])).toEqual({ is: "none" });
    expect(checksState(defs, [r("types", "passed"), r("tests", "passed", true)])).toEqual({ is: "stale" });
    expect(checksState(defs, [r("types", "failed", true)])).toEqual({ is: "stale" });
    expect(checksState(defs, [r("types", "passed"), r("tests", "running")])).toEqual({ is: "running" });
  });
  it("forgets a check the workspace no longer has", () => {
    expect(checksState([{ id: "types" }], [r("types", "passed"), r("gone", "failed")])).toEqual({ is: "passed" });
  });
});
