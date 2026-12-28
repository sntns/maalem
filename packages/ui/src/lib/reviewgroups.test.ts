import { describe, expect, test } from "vitest";
import { foldGroups, groupFiles, isTestFile } from "./reviewgroups";

const f = (path: string, adds = 1, dels = 0) => ({ path, adds, dels });
const labels = (paths: string[]) => Object.fromEntries(groupFiles(paths.map((p) => f(p))).map((g) => [g.dir, g.label]));

describe("groupFiles", () => {
  test("drops the start every folder shares, whatever is at the root, and a src that says nothing", () => {
    expect(labels(["CLAUDE.md", "packages/ui/src/components/A.vue", "packages/ui/src/lib/a.ts", "packages/daemon/src/b.ts", "packages/daemon/src/handlers/c.ts"])).toEqual({
      "": "", "packages/ui/src/components": "ui / components", "packages/ui/src/lib": "ui / lib", "packages/daemon/src": "daemon", "packages/daemon/src/handlers": "daemon / handlers",
    });
  });
  test("a top folder that holds several groups goes too, unless two folders would then have the same name", () => {
    expect(labels(["packages/ui/src/a.ts", "packages/daemon/src/b.ts", "scripts/lib/x.ts"])).toEqual({ "packages/ui/src": "ui", "packages/daemon/src": "daemon", "scripts/lib": "scripts / lib" });
    expect(labels(["packages/ui/a.ts", "packages/api/b.ts", "extensions/ui/c.ts", "extensions/git/d.ts"])).toMatchObject({ "packages/ui": "ui", "extensions/ui": "extensions / ui" });
  });
  test("keeps src when its parent changed too, and never leaves a folder without a name", () => {
    expect(labels(["ui/package.json", "ui/src/a.ts", "x/a.ts"])).toMatchObject({ ui: "ui", "ui/src": "ui / src" });
    expect(labels(["a/b/src/x.ts"])).toEqual({ "a/b/src": "src" });
    expect(labels(["a/x.ts", "a/b/y.ts"])).toEqual({ a: "a", "a/b": "b" });
  });
  test("the biggest change first, tests after the code, in the groups as between them", () => {
    const g = groupFiles([f("a/x.test.ts", 900), f("a/small.ts", 2), f("a/big.ts", 50, 5), f("b/main.ts", 80), f("c/only.test.ts", 999)]);
    expect(g.map((x) => x.files.map((y) => y.path))).toEqual([["b/main.ts"], ["a/big.ts", "a/small.ts", "a/x.test.ts"], ["c/only.test.ts"]]);
  });
});

describe("foldGroups", () => {
  const many = groupFiles(["a", "b", "c", "d", "e"].flatMap((d, i) => Array.from({ length: 9 }, (_, k) => f(`${d}/f${k}${k > 5 ? ".test" : ""}.ts`, 100 - i * 10 - k))));
  const said = (r: ReturnType<typeof foldGroups>) => r.shown.map((x) => `${x.group.dir} ${x.files.length}+${x.more}(${x.tests})`);
  test("a short list is whole", () => {
    const r = foldGroups(groupFiles([f("a/x.ts"), f("a/y.ts"), f("b/z.ts")]), new Set(), false);
    expect(r.rest).toEqual([]);
    expect(r.shown.every((x) => x.more === 0)).toBe(true);
  });
  test("a long one shows the main files of the first folders and one line for the others", () => {
    const r = foldGroups(many, new Set(), false);
    expect(said(r)).toEqual(["a 3+6(3)", "b 2+7(3)"]);
    expect(r.rest.map((g) => g.dir)).toEqual(["c", "d", "e"]);
  });
  test("a folder unfolded shows everything, in its place; the others unfold to a line each", () => {
    expect(said(foldGroups(many, new Set(["a"]), false))[0]).toBe("a 9+0(0)");
    expect(said(foldGroups(many, new Set(["d"]), true))).toEqual(["a 3+6(3)", "b 2+7(3)", "c 0+9(0)", "d 9+0(0)", "e 0+9(0)"]);
  });
  test("one file left out is shown instead of being counted", () => {
    const g = groupFiles([...Array.from({ length: 4 }, (_, k) => f(`a/${k}.ts`, 50)), ...Array.from({ length: 20 }, (_, k) => f(`b/${k}.ts`))]);
    expect(foldGroups(g, new Set(), false).shown[0]).toMatchObject({ more: 0 });
  });
});

test("isTestFile", () => {
  expect(["a.test.ts", "x/a_test.go", "tests/a.py", "a/__tests__/b.js", "b.spec.tsx"].every(isTestFile)).toBe(true);
  expect(["latest.ts", "a/contest.ts", "testing/a.ts"].some(isTestFile)).toBe(false);
});
