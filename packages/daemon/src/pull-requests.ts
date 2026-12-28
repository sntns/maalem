import type { SessionEvent, SessionPullRequest } from "@maalem/protocol";
import { eventAs } from "@maalem/protocol";
import type { PullRequestGlance } from "@maalem/ext-api";
import { toolOutput } from "./artifacts.js";
import type { Look } from "./ci-follow.js";

/** How often an open pull request is looked at, and one the forge would not answer for. */
export const PR_POLL_MS = 60_000;
export const PR_RETRY_MS = 5 * 60_000;
/** Pull requests followed for one session: the last ones it opened. */
const PER_SESSION = 20;

export interface PullRequestDeps {
  /** The open sessions, with the pull requests recorded by their deliveries and the main checkouts of their repositories. */
  sessions(): { id: string; events: readonly SessionEvent[]; recorded: string[]; dirs: string[] }[];
  /** The forge this URL is a pull request of, asked about it for the repository checked out in `dir`. */
  forge(url: string): { number: number; glance(dir: string): Promise<PullRequestGlance> } | undefined;
  /** The session's agent opened this pull request by itself. */
  record(session: string, url: string): void;
  /** Does anybody need to know, for this session? The forge is not asked for nobody. */
  watched(session: string): boolean;
  /** The forge was just asked: how the pull request stands, and what it takes to act on it (when the forge gave its commit). */
  looked?(session: string, pr: SessionPullRequest, look?: Look): void;
  changed(): void;
  log(message: string): void;
  now(): number;
}

/** GitHub's words for a merge it would accept; the others are a rule still to meet, or an answer not worked out yet. */
const LANDABLE = ["clean", "unstable", "has_hooks"];
const BLOCKED = ["blocked", "behind", "dirty"];

/** What a pull request's checks come to: one failure is a failure, whatever still runs. */
export function ciOf(checks: PullRequestGlance["checks"]): SessionPullRequest["ci"] {
  if (checks.some((c) => c.status === "failure")) return "failed";
  if (checks.some((c) => c.status === "pending")) return "running";
  return checks.some((c) => c.status === "success") ? "passed" : "none";
}

const same = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
/** The command itself, not a text that names it: at the start of a line or after a separator, maybe with variables set for it. */
const CREATES = /(?:^|[;&|(])\s*(?:\w+=\S*\s+)*(?:gh\s+pr|glab\s+mr)\s+create\b(?![^\n;&|]*\s--help\b)/m;

/**
 * The pull requests of the open sessions and how their checks go. A session's are those it opened: through Maalem's delivery, or by its
 * agent in a shell (read in what the command printed, and written to its log). Only what is asked to the forge is kept in memory.
 */
export class PullRequests {
  private known = new Map<string, { at: number; pr?: SessionPullRequest; failed?: boolean }>();
  /** The addresses read in each session's log so far (a log only grows, and can hold tens of thousands of events). */
  private opened = new Map<string, { read: number; urls: string[] }>();
  private creating = new Map<string, Set<string>>();
  private running?: Promise<void>;

  constructor(private readonly d: PullRequestDeps) {}

  /** An event of a session: finds the pull request its agent just opened. */
  see(session: string, ev: SessionEvent): void {
    const u = eventAs(ev, "update")?.data as { toolCallId?: string; status?: string; rawInput?: { command?: unknown } | null; content?: unknown; rawOutput?: unknown } | undefined;
    if (!u?.toolCallId) return;
    const calls = this.creating.get(session) ?? new Set<string>();
    if (typeof u.rawInput?.command === "string" && CREATES.test(u.rawInput.command)) this.creating.set(session, calls.add(u.toolCallId));
    if (!calls.has(u.toolCallId) || (u.status !== "completed" && u.status !== "failed")) return;
    calls.delete(u.toolCallId);
    if (u.status === "failed") return;
    // the command prints the address last
    const url = (toolOutput(u).match(/https:\/\/[^\s"'<>\\)]+/g) ?? []).findLast((x) => this.d.forge(x));
    const s = this.d.sessions().find((x) => x.id === session);
    if (!url || !s || this.urls(s).some((x) => same(x, url))) return;
    this.d.record(session, url);
    void this.tick();
  }

  private urls(s: { id: string; events: readonly SessionEvent[]; recorded: string[] }): string[] {
    const own = this.opened.get(s.id) ?? { read: 0, urls: [] };
    this.opened.set(s.id, own);
    for (; own.read < s.events.length; own.read++) {
      const url = eventAs(s.events[own.read]!, "pull_request")?.data.url;
      if (url) own.urls.push(url);
    }
    return [...new Set([...own.urls, ...s.recorded])].slice(-PER_SESSION);
  }

  /** Ask again at the next look: the session may just have pushed. */
  due(session: string): void {
    const s = this.d.sessions().find((x) => x.id === session);
    for (const url of s ? this.urls(s) : []) {
      const k = this.known.get(url);
      if (k && !k.failed && k.pr?.state === "open") k.at = 0;
    }
  }

  of(session: { id: string; events: readonly SessionEvent[]; recorded: string[] }): SessionPullRequest[] {
    return this.urls(session).flatMap((url) => this.known.get(url)?.pr ?? []);
  }

  /** Looks at the pull requests whose turn it is. One look at a time. */
  tick(): Promise<void> {
    return (this.running ??= this.look().finally(() => (this.running = undefined)));
  }

  private async look(): Promise<void> {
    let changed = false;
    const live = new Set<string>();
    for (const s of this.d.sessions()) {
      for (const url of this.urls(s)) {
        if (live.has(url)) continue;
        live.add(url);
        if (!this.d.watched(s.id)) continue;
        const was = this.known.get(url);
        if (was?.pr?.state === "merged") continue; // for good; a closed one may be reopened
        if (was && this.d.now() - was.at < (was.failed || was.pr?.state === "closed" ? PR_RETRY_MS : PR_POLL_MS)) continue;
        const at = this.d.now();
        try {
          const got = await this.ask(url, s.dirs);
          const pr = got?.pr;
          this.known.set(url, { at, ...(pr ? { pr } : { failed: true }) });
          changed ||= JSON.stringify(pr) !== JSON.stringify(was?.pr);
          if (got) this.d.looked?.(s.id, got.pr, got.look);
        } catch (e) {
          // what was known stays: a forge out of reach does not make a green pull request unknown
          if (!was?.failed) this.d.log(`could not read ${url}: ${e instanceof Error ? e.message : e}`);
          this.known.set(url, { at, ...(was?.pr ? { pr: was.pr } : {}), failed: true });
        }
      }
    }
    for (const url of this.known.keys()) if (!live.has(url)) this.known.delete(url);
    if (changed) this.d.changed();
  }

  /** The forge answers by number, for a repository: it is this pull request only if the address is the same. */
  private async ask(url: string, dirs: string[]): Promise<{ pr: SessionPullRequest; look?: Look } | undefined> {
    const forge = this.d.forge(url);
    if (!forge) return undefined;
    let error: unknown;
    for (const dir of dirs) {
      try {
        const g = await forge.glance(dir);
        if (!same(g.url, url)) continue;
        const pr: SessionPullRequest = { number: g.number, ...(g.title ? { title: g.title.slice(0, 200) } : {}), url: g.url, state: g.state, ci: ciOf(g.checks), ...(g.draft ? { draft: true } : {}), ...(g.state === "open" && g.mergeable === false ? { conflict: true } : {}) };
        if (!g.headSha) return { pr };
        const named = (status: string) => g.checks.filter((c) => c.status === status).map((c) => c.name);
        return { pr, look: { dir, head: g.head, sha: g.headSha, pending: named("pending").length > 0, failed: named("failure"), landable: g.mergeable === true && (g.mergeState === undefined || LANDABLE.includes(g.mergeState)), blocked: g.mergeable === false || BLOCKED.includes(g.mergeState ?? "") } };
      } catch (e) {
        error = e;
      }
    }
    if (error) throw error;
    return undefined;
  }
}
