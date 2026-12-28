import { describe, expect, test } from "bun:test";
import type { CiAccess } from "@maalem/ext-api";
import type { CiRun } from "@maalem/protocol";
import { CI_FRESH_MS, CI_LOG_MAX, Ci } from "./ci.js";

const run = (over: Partial<CiRun> = {}): CiRun => ({ branch: "main", title: "t", sha: "abc", at: 1, state: "failed", url: "https://forge.test/o/r/pull/7", jobs: [{ id: "1", name: "check", state: "failed", log: true, steps: [{ name: "Run bun test", state: "failed", startedAt: 5 }] }, { id: "2", name: "app", state: "running" }], ...over });
/** A forge that has `/r` and `/r-next` (one repository) and `/other`; `/local` is on none. */
function setup(over: Partial<CiAccess> = {}) {
  const asked: string[] = [];
  let now = 0;
  const forge: CiAccess = {
    place: async (dir) => ({ "/r": "forge.test/o/r", "/r-next": "forge.test/o/r", "/other": "forge.test/o/other" })[dir],
    repo: async (dir) => (asked.push(dir), { name: dir.slice(1), runs: [run()] }),
    run: async (dir) => (asked.push(`run ${dir}`), run(dir === "/other" ? { url: "https://forge.test/o/other/pull/7" } : {})),
    log: async (_dir, job, step) => `${job} ${step?.name} ${step?.startedAt}`,
    rerun: async (dir, n) => void asked.push(`rerun ${dir} ${n}`),
    ...over,
  };
  return { ci: new Ci({ forges: () => [forge], now: () => now }), asked, later: (ms: number) => (now += ms) };
}
const repos = ["/r", "/r-next", "/other", "/local"].map((path) => ({ id: path.slice(1), name: path.slice(1), path }));

describe("Ci", () => {
  test("lists each repository of a forge once, whatever the folders, and asks again only after a while", async () => {
    const { ci, asked, later } = setup();
    expect((await ci.list(repos)).map((r) => [r.name, r.repos])).toEqual([["r", ["r", "r-next"]], ["other", ["other"]]]);
    await ci.list(repos);
    expect(asked).toEqual(["/r", "/other"]);
    later(CI_FRESH_MS);
    await ci.list(repos);
    expect(asked).toHaveLength(4);
  });

  test("a repository that cannot be read says why, hides no other, and is asked again at once", async () => {
    let down = true;
    const { ci } = setup({ repo: async (dir) => { if (dir === "/r" && down) throw new Error("gh is not signed in"); return { name: dir, runs: [] }; } });
    expect(await ci.list(repos)).toMatchObject([{ name: "o/r", error: "gh is not signed in", runs: [] }, { name: "/other" }]);
    down = false;
    expect((await ci.list(repos))[0]!.error).toBeUndefined();
  });

  test("a session's pull request is looked for by its address among its repositories, not by its number alone", async () => {
    const { ci } = setup();
    const t = { dirs: ["/local", "/r", "/other"], number: 7, url: "https://forge.test/o/other/pull/7" };
    expect((await ci.run(t)).url).toBe(t.url);
    await expect(ci.run({ ...t, url: "https://forge.test/o/gone/pull/7" })).rejects.toThrow("no forge");
    await expect(ci.run({ dirs: ["/local"] })).rejects.toThrow("no forge");
  });

  test("the log is of a job of that run, cut to its end", async () => {
    const { ci } = setup();
    expect(await ci.log({ dirs: ["/r"] }, "1", "Run bun test")).toBe("1 Run bun test 5");
    await expect(ci.log({ dirs: ["/r"] }, "2")).rejects.toThrow("no log yet");
    await expect(ci.log({ dirs: ["/r"] }, "999")).rejects.toThrow("no log yet");
    expect(await setup({ log: async () => `${"x".repeat(CI_LOG_MAX)}end` }).ci.log({ dirs: ["/r"] }, "1")).toEndWith("xend");
  });

  test("running again forgets the list that was kept", async () => {
    const { ci, asked } = setup();
    await ci.list(repos);
    await ci.rerun({ dirs: ["/r"], number: 7 });
    await ci.list(repos);
    expect(asked).toEqual(["/r", "/other", "run /r", "rerun /r 7", "/r"]);
  });
});
