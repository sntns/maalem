import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { createHash } from "node:crypto";
import { BrowserSignIn, endPage, signInAsked } from "./sign-in.js";

const SERVICE = "https://maalem.dev";

describe("which navigation is the sign-in", () => {
  const own = [SERVICE, "http://127.0.0.1:4317"];
  it("the service's own, with the page to come back to", () => {
    expect(signInAsked(`${SERVICE}/auth/github`, own)).toEqual({ service: SERVICE, back: "/" });
    expect(signInAsked(`${SERVICE}/auth/github?return=${encodeURIComponent("/pair?code=AAAA-BBBB")}`, own)).toEqual({ service: SERVICE, back: "/pair?code=AAAA-BBBB" });
  });
  it("never comes back to another site", () => {
    for (const evil of ["//evil.test/x", "https://evil.test", "/\\evil.test", "javascript:alert(1)", "@evil.test"])
      expect(signInAsked(`${SERVICE}/auth/github?return=${encodeURIComponent(evil)}`, own)?.back).toBe("/");
  });
  it("nothing else", () => {
    for (const url of [`${SERVICE}/`, `${SERVICE}/auth/github/callback?code=x`, "https://evil.test/auth/github", "https://github.com/login", "not a url"]) expect(signInAsked(url, own)).toBeUndefined();
  });
});

describe("signing in with the system's browser", () => {
  const made: BrowserSignIn[] = [];
  afterEach(async () => {
    // an attempt on a service that does not know it ends the one before, and its port
    for (const s of made.splice(0)) await s.begin("https://over.test");
  });
  /** A service that gives `good-code…` to whoever holds the verifier of the page that was opened. */
  function make(o: { version?: unknown; open?: () => Promise<void> } = {}) {
    const opened: URL[] = [], traded: RequestInit[] = [], signedIn: string[] = [];
    let now = 1000;
    const signIn = new BrowserSignIn({
      now: () => now,
      open: o.open ?? (async (url) => void opened.push(new URL(url))),
      page: (ok) => endPage(ok ? "yes" : "no", ""),
      signedIn: (service) => void signedIn.push(service),
      fetch: async (url, init) => {
        if (url.startsWith("https://over.test")) return new Response("not found", { status: 404 });
        expect(url).toBe(`${SERVICE}/auth/desktop/token`);
        if (init.method === "GET") return "version" in o ? new Response(String(o.version), { status: o.version === 404 ? 404 : 200 }) : Response.json({ desktopSignIn: 1 });
        traded.push(init);
        const { code, verifier } = JSON.parse(String(init.body)) as { code: string; verifier: string };
        const challenge = createHash("sha256").update(verifier).digest("base64url");
        return new Response("{}", { status: code === "good" && opened.some((u) => u.searchParams.get("challenge") === challenge) ? 200 : 400 });
      },
    });
    made.push(signIn);
    const answer = (to: URL, q: { code?: string; state?: string } = {}, init: RequestInit = {}) =>
      fetch(`http://127.0.0.1:${to.searchParams.get("port")}/callback?${new URLSearchParams({ code: "good", state: to.searchParams.get("state")!, ...q })}`, init);
    return { signIn, opened, traded, signedIn, answer, later: (ms: number) => void (now += ms) };
  }

  it("opens the service's page, then trades the code it gets back", async () => {
    const t = make();
    expect(await t.signIn.begin(SERVICE)).toBe(true);
    const [to] = t.opened;
    expect(to!.origin + to!.pathname).toBe(`${SERVICE}/auth/desktop`);
    expect([...to!.searchParams.keys()].sort()).toEqual(["challenge", "port", "state"]);
    const r = await t.answer(to!);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("yes");
    expect(t.signedIn).toEqual([SERVICE]);
    // the secret is only ever told to the service, never to the browser
    expect(to!.href).not.toContain((JSON.parse(String(t.traded[0]!.body)) as { verifier: string }).verifier);
    await expect(t.answer(to!)).rejects.toThrow(); // one answer, then nobody listens
  });
  it("an answer to another question changes nothing, and ours is still waited for", async () => {
    const t = make();
    await t.signIn.begin(SERVICE);
    expect((await t.answer(t.opened[0]!, { state: "somebody-else" })).status).toBe(400);
    expect((await t.answer(t.opened[0]!, {}, { method: "POST" })).status).toBe(404);
    expect((await t.answer(t.opened[0]!, {}, { headers: { host: "rebound.test" } })).status).toBe(404);
    expect(t.traded).toEqual([]);
    expect((await t.answer(t.opened[0]!)).status).toBe(200);
  });
  it("a code the service refuses signs nobody in, and says so", async () => {
    const t = make();
    await t.signIn.begin(SERVICE);
    const r = await t.answer(t.opened[0]!, { code: "bad" });
    expect(r.status).toBe(400);
    expect(await r.text()).toContain("no");
    expect(t.signedIn).toEqual([]);
  });
  it("leaves it to the window for a service from before, or without a browser", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    for (const version of [404, "<html>a page of some network</html>", '{"desktopSignIn":2}', "null"]) {
      const t = make({ version });
      expect(await t.signIn.begin(SERVICE)).toBe(false);
      expect(t.opened).toEqual([]);
    }
    expect(await make({ open: () => Promise.reject(new Error("no browser")) }).signIn.begin(SERVICE)).toBe(false);
    warn.mockRestore();
  });
  it("windows signed out together open one page; asked again later, a new one replaces it", async () => {
    const t = make();
    expect(await Promise.all([t.signIn.begin(SERVICE), t.signIn.begin(SERVICE)])).toEqual([true, true]);
    expect(t.opened).toHaveLength(1);
    t.later(5000);
    expect(await t.signIn.begin(SERVICE)).toBe(true);
    expect(t.opened).toHaveLength(2);
    await expect(t.answer(t.opened[0]!)).rejects.toThrow();
    expect((await t.answer(t.opened[1]!)).status).toBe(200);
  });
});

it("the last page escapes its text", () => expect(endPage("<b>", 'a"&')).toContain("<h1>&#60;b&#62;</h1><p>a&#34;&#38;</p>"));
