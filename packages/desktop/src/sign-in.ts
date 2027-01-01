/**
 * Signing in to the hosted service with the system's browser, where passkeys and the password manager work (GitHub's page cannot use
 * them in the app's own window). RFC 8252, with a loopback address for the way back: it needs nothing registered with the system, so it
 * is the same on macOS, Windows, an AppImage and a run from the sources, and no other program can claim it as it could a `maalem://`.
 *
 * The browser only ever carries a code that works once, for a minute, with the secret kept here (PKCE). The app trades it for its
 * session cookie itself. No Electron here.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

/** A page of the app goes to the service's sign-in: which service, and the page to come back to. */
export function signInAsked(url: string, own: string[]): { service: string; back: string } | undefined {
  if (!URL.canParse(url)) return undefined;
  const u = new URL(url);
  if (!own.includes(u.origin) || u.pathname !== "/auth/github") return undefined;
  const asked = u.searchParams.get("return") ?? "/";
  const back = URL.canParse(asked, u.origin) ? new URL(asked, u.origin) : undefined;
  return { service: u.origin, back: back?.origin === u.origin && asked.startsWith("/") ? back.pathname + back.search : "/" };
}

const secret = () => randomBytes(32).toString("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** How long the person has to sign in before the app stops listening. */
const PATIENCE_MS = 10 * 60_000;
/** Several windows that find out together that they are signed out open one page, not one each. */
const TOGETHER_MS = 3000;

export interface SignInDeps {
  /** The windows' own: the session cookie of the answer lands with theirs. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** The system's browser. */
  open: (url: string) => Promise<void>;
  /** What the browser shows at the end. */
  page: (ok: boolean) => string;
  signedIn: (service: string) => void;
  now?: () => number;
}

interface Attempt { service: string; startedAt: number; began: Promise<boolean>; end: () => void }

export class BrowserSignIn {
  private attempt: Attempt | undefined;
  constructor(private readonly d: SignInDeps) {}

  /** False when it cannot be done this way (a service from before it, no browser): the caller signs in in its window, as before. */
  begin(service: string): Promise<boolean> {
    const now = (this.d.now ?? Date.now)();
    if (this.attempt?.service === service && now - this.attempt.startedAt < TOGETHER_MS) return this.attempt.began;
    this.attempt?.end(); // asked again: the page of before was closed, or lost
    const mine: Attempt = { service, startedAt: now, began: Promise.resolve(false), end: () => {} };
    this.attempt = mine;
    mine.began = this.start(mine).catch((e: unknown) => {
      console.warn("maalem: no sign-in through the browser:", message(e));
      this.finish(mine);
      return false;
    });
    return mine.began;
  }

  private finish(attempt: Attempt) {
    attempt.end();
    if (this.attempt === attempt) this.attempt = undefined;
  }

  private async start(mine: Attempt): Promise<boolean> {
    const known = await this.d.fetch(`${mine.service}/auth/desktop/token`, { method: "GET", signal: AbortSignal.timeout(5000) });
    const version = known.ok ? ((await known.json().catch(() => undefined)) as { desktopSignIn?: unknown } | undefined)?.desktopSignIn : undefined;
    if (version !== 1) {
      this.finish(mine);
      return false;
    }
    const verifier = secret(), state = secret();
    const port = await this.listen(mine, state, (code) => this.trade(mine.service, code, verifier));
    if (this.attempt !== mine) return true; // replaced meanwhile: one page is enough
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    await this.d.open(`${mine.service}/auth/desktop?${new URLSearchParams({ port: String(port), challenge, state })}`);
    return true;
  }

  /** Waits for the browser on a port of this machine only. Resolves with the port. */
  private listen(mine: Attempt, state: string, trade: (code: string) => Promise<boolean>): Promise<number> {
    let port = 0;
    const server = http.createServer((req, res) => {
      const say = (status: number, ok: boolean) =>
        res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", connection: "close" }).end(this.d.page(ok));
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      // a name somebody points at this machine is not this address
      if (req.method !== "GET" || req.headers.host !== `127.0.0.1:${port}` || url.pathname !== "/callback") return void res.writeHead(404, { connection: "close" }).end();
      // not the answer to what this app asked, such as a link to somebody else's account: still waiting for ours
      if (!same(url.searchParams.get("state") ?? "", state)) return void say(400, false);
      this.finish(mine); // one answer; this one is still given
      trade(url.searchParams.get("code") ?? "").then(
        (ok) => {
          say(ok ? 200 : 400, ok);
          if (ok) this.d.signedIn(mine.service);
        },
        (e: unknown) => {
          console.warn("maalem: the sign-in did not finish:", message(e));
          say(502, false);
        },
      );
    });
    const timer = setTimeout(() => this.finish(mine), PATIENCE_MS);
    timer.unref();
    mine.end = () => {
      clearTimeout(timer);
      server.close();
    };
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        port = (server.address() as AddressInfo).port;
        // replaced while it was getting ready
        if (this.attempt !== mine) mine.end();
        resolve(port);
      });
    });
  }

  private async trade(service: string, code: string, verifier: string): Promise<boolean> {
    const r = await this.d.fetch(`${service}/auth/desktop/token`, { method: "POST", credentials: "include", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, verifier }), signal: AbortSignal.timeout(20_000) });
    return r.ok;
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The last page in the browser. */
export const endPage = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Maalem</title><style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:1.5rem;box-sizing:border-box;font:16px/1.55 system-ui,sans-serif;color:#D4EAE3;background:#043A46}
h1{margin:0 0 .5rem;font-size:1.3rem}p{margin:0;color:#94C3CE}
</style><h1>${esc(title)}</h1><p>${esc(text)}</p>`;
