import { describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DaemonExtension } from "@maalem/ext-api";
import { ExtensionHost, readConfig } from "./extensions.js";

const cfg = (over: Partial<Awaited<ReturnType<typeof readConfig>>> = {}) => ({ disable: [], external: [], config: {}, ...over });
const ext = (id: string, over: Partial<DaemonExtension> = {}): DaemonExtension => ({ id, name: id, version: "1", activate: () => ({}), ...over });
const host = async (dir?: string) => new ExtensionHost({ dataDir: dir ?? (await mkdtemp(path.join(os.tmpdir(), "maalem-ext-"))), sessionDirs: (id) => (id === "s1" ? ["/work/s1"] : []), repos: () => [] });

const stubReq = { user: {} as never, repos: () => [], sessionDirs: () => [], delivery: () => ({ check() {}, record() {} }) };

describe("extension host", () => {
  it("activates extensions, collects agents and routes messages", async () => {
    const h = await host();
    const seen: unknown[] = [];
    await h.load(
      [
        ext("a", { activate: (ctx) => ({ agents: [{ id: "agent-a", label: "A", launch: () => ({ command: "a", args: [] }) }], handlers: { ping: (d, req) => (seen.push([d, ctx.sessionDirs("s1")]), req.reply("pong", d)) } }) }),
        ext("b"),
      ],
      cfg(),
    );
    expect(h.summaries().map((s) => s.id)).toEqual(["a", "b"]);
    expect(h.provider("agent-a")?.label).toBe("A");
    const replies: unknown[] = [];
    await h.handle("a", "ping", { x: 1 }, { ...stubReq, reply: (t, d) => replies.push([t, d]) });
    expect(seen).toEqual([[{ x: 1 }, ["/work/s1"]]]);
    expect(replies).toEqual([["pong", { x: 1 }]]);
    await expect(h.handle("a", "nope", {}, { ...stubReq, reply() {} })).rejects.toThrow("does not handle");
    await expect(h.handle("zzz", "ping", {}, { ...stubReq, reply() {} })).rejects.toThrow("does not handle");
  });

  it("leaves out disabled extensions", async () => {
    const h = await host();
    await h.load([ext("a"), ext("b", { activate: () => ({ agents: [{ id: "agent-b", label: "B", launch: () => ({ command: "b", args: [] }) }] }) })], cfg({ disable: ["b"] }));
    expect(h.summaries().map((s) => s.id)).toEqual(["a"]);
    expect(h.provider("agent-b")).toBeUndefined();
  });

  it("a failing extension is reported, not fatal; duplicates are refused", async () => {
    const h = await host();
    await h.load([ext("ok"), ext("bad", { activate: () => { throw new Error("boom"); } }), ext("ok")], cfg());
    const by = Object.fromEntries(h.summaries().map((s) => [s.id + (s.error ? "!" : ""), s]));
    expect(Object.keys(by).sort()).toEqual(["bad!", "ok", "ok!"]);
    expect(by["bad!"]!.error).toBe("boom");
    expect(by["ok!"]!.error).toBe("duplicate extension id");
  });

  it("collects extension settings and refuses keys outside the extension's namespace", async () => {
    const h = await host();
    const def = (key: string) => ({ key, label: "", description: "", category: "x", scopes: ["user" as const], type: "boolean" as const, default: false });
    await h.load([ext("a", { activate: () => ({ settings: [def("a.flag")] }) }), ext("b", { activate: () => ({ settings: [def("a.sneaky")] }) })], cfg());
    expect(h.settings().map((d) => d.key)).toEqual(["a.flag"]);
    expect(h.summaries().find((s) => s.id === "b")?.error).toContain('must start with "b."');
  });

  it("a preview detector that fails counts as nothing to show, and is logged", async () => {
    const logged: string[] = [];
    const h = new ExtensionHost({ dataDir: await mkdtemp(path.join(os.tmpdir(), "maalem-ext-")), sessionDirs: () => [], repos: () => [], log: (m) => logged.push(m) });
    await h.load([ext("a", { activate: () => ({ previews: { yes: () => true, no: async () => false, boom: () => { throw new Error("adb gone"); } } }) })], cfg());
    expect(Object.fromEntries(await h.previewRelevance(["/w"]))).toEqual({ "ext:a:yes": true, "ext:a:no": false, "ext:a:boom": false });
    expect(logged.some((m) => m.includes("ext:a:boom") && m.includes("adb gone"))).toBe(true);
  });

  it("refuses two agents with the same id", async () => {
    const h = await host();
    const a = (id: string) => ext(id, { activate: () => ({ agents: [{ id: "same", label: id, launch: () => ({ command: id, args: [] }) }] }) });
    await h.load([a("one"), a("two")], cfg());
    expect(h.providers()).toHaveLength(1);
    expect(h.summaries().find((s) => s.id === "two")?.error).toContain("already provided");
  });

  it("reports agent availability", async () => {
    const h = await host();
    await h.load([ext("a", { activate: () => ({ agents: [{ id: "x", label: "X", availability: async () => ({ ok: false, reason: "not installed" }), launch: () => ({ command: "x", args: [] }) }] }) })], cfg());
    expect(await h.agents()).toEqual([{ id: "x", label: "X", extension: "a", available: false, reason: "not installed" }]);
  });

  it("loads an external extension only when the config lists it, and serves its files from its folder only", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "maalem-ext-"));
    const e = path.join(dir, "extensions", "hello");
    await mkdir(e, { recursive: true });
    await writeFile(path.join(e, "manifest.json"), JSON.stringify({ id: "hello", name: "Hello", version: "1.0.0", daemon: "daemon.mjs", ui: "ui.js" }));
    await writeFile(path.join(e, "daemon.mjs"), `export default { id: "hello", name: "Hello", version: "1.0.0", activate: () => ({ handlers: { hi: (d, req) => req.reply("hi", d) } }) };`);
    await writeFile(path.join(e, "ui.js"), "export default {};");
    await writeFile(path.join(dir, "secret.txt"), "nope");

    const off = await host(dir);
    await off.load([], cfg());
    expect(off.summaries()).toEqual([]); // present on disk but not opted in

    const on = await host(dir);
    await on.load([], cfg({ external: ["hello"] }));
    expect(on.summaries()).toEqual([{ id: "hello", name: "Hello", version: "1.0.0", builtin: false, ui: "/api/ext/hello/assets/ui.js" }]);
    const out: unknown[] = [];
    await on.handle("hello", "hi", 7, { ...stubReq, reply: (t, d) => out.push([t, d]) });
    expect(out).toEqual([["hi", 7]]);
    expect(await on.asset("hello", "ui.js")).toBe(path.join(e, "ui.js"));
    expect(await on.asset("hello", "../../secret.txt")).toBeUndefined();
    expect(await on.asset("hello", "missing.js")).toBeUndefined();
  });

  it("an external id that does not match its folder is rejected", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "maalem-ext-"));
    const e = path.join(dir, "extensions", "one");
    await mkdir(e, { recursive: true });
    await writeFile(path.join(e, "manifest.json"), JSON.stringify({ id: "two", name: "x", version: "1" }));
    const h = await host(dir);
    await h.load([], cfg({ external: ["one"] }));
    expect(h.summaries()[0]!.error).toContain("does not match");
  });

  it("reads the config file, with defaults and a readable error", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "maalem-ext-"));
    expect(await readConfig(dir)).toEqual({ disable: [], external: [], config: {} });
    await writeFile(path.join(dir, "config.json"), JSON.stringify({ extensions: { disable: ["android"] } }));
    expect((await readConfig(dir)).disable).toEqual(["android"]);
    await writeFile(path.join(dir, "config.json"), "{ nope");
    await expect(readConfig(dir)).rejects.toThrow("config.json");
  });
});

describe("pull requests", () => {
  it("finds the forge that owns a pull request URL, with its number", async () => {
    const h = await host();
    const access = (re: RegExp) => ({ mergeMethods: ["merge" as const], numberOf: (u: string) => Number(re.exec(u)?.[1]) || undefined, status: async () => { throw new Error("unused"); }, merge: async () => {} });
    await h.load([ext("gh", { activate: () => ({ pullRequests: access(/\/pull\/(\d+)/) }) }), ext("gl", { activate: () => ({ pullRequests: access(/merge_requests\/(\d+)/) }) })], cfg());
    expect(h.pullRequest("https://github.com/o/r/pull/4")).toMatchObject({ extension: "gh", number: 4 });
    expect(h.pullRequest("https://gitlab.com/o/r/-/merge_requests/9")).toMatchObject({ extension: "gl", number: 9 });
    expect(h.pullRequest("https://example.com/nothing")).toBeUndefined();
  });
  it("refuses a malformed contribution, and a matcher that throws only loses its own turn", async () => {
    const h = await host();
    const ok = { mergeMethods: ["merge" as const], numberOf: (u: string) => (u.includes("/pull/") ? 4 : undefined), status: async () => { throw new Error("unused"); }, merge: async () => {} };
    await h.load([
      ext("bad", { activate: () => ({ pullRequests: { numberOf: "nope" } as never }) }),
      ext("boom", { activate: () => ({ pullRequests: { ...ok, numberOf: () => { throw new Error("regex blew up"); } } }) }),
      ext("good", { activate: () => ({ pullRequests: ok }) }),
    ], cfg());
    expect(h.summaries().find((x) => x.id === "bad")).toMatchObject({ error: expect.stringContaining("pullRequests") });
    expect(h.pullRequest("https://github.com/o/r/pull/4")).toMatchObject({ extension: "good", number: 4 });
  });
});
