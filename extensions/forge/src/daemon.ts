import { defineExtension, type CiAccess, type DaemonExtension, type ExtRequest, type PullRequestAccess } from "@maalem/ext-api";
import { z } from "zod";
import { run } from "./exec.js";
import type { ForgeAdapter, PrCheck } from "./model.js";
import { parseRemote } from "./remote.js";

const Repo = z.object({ repo: z.string().max(100) });
const Num = Repo.extend({ number: z.number().int().min(1).max(10_000_000) });
const Body = z.string().trim().min(1).max(20_000);
const ListReq = Repo.extend({ state: z.enum(["open", "closed", "all"]).default("open"), count: z.boolean().optional() });
const CommentReq = Num.extend({ body: Body });
const InlineReq = Num.extend({ body: Body, path: z.string().min(1).max(1000), line: z.number().int().min(1).max(1_000_000), side: z.enum(["old", "new"]).default("new") });
const ReviewReq = Num.extend({ verdict: z.enum(["approve", "request_changes", "comment"]), body: z.string().trim().max(20_000).default("") });
const MergeReq = Num.extend({ method: z.enum(["merge", "squash", "rebase"]) });

const MAX_DIFF = 1_500_000;

/** Everything we post goes out under the account of the machine; say who actually wrote it. */
export const signed = (body: string, req: ExtRequest) => `${body}\n\n<sub>Posted from Maalem by ${req.user.name}</sub>`;

function repoDir(req: ExtRequest, id: string): string {
  const r = req.repos().find((x) => x.id === id);
  if (!r) throw new Error("unknown repository");
  return r.path;
}

/**
 * Builds an extension that serves the pull request panel for one forge.
 *
 * Reading is open to every signed-in user. Commenting and reviewing are open to members too, but are signed with
 * their name since the forge sees only the machine's account. Merging and closing are admin-only: they cannot be undone
 * from here and they act with the machine's credentials.
 */
export function createForgeExtension(opts: { id: string; name: string; version: string; description: string; adapter: ForgeAdapter; /** The number of a pull request URL of this forge (its host checked), else undefined. */ prNumber: (url: string) => number | undefined; /** Is a repository whose `origin` is on this host one of this forge's? */ ownsHost: (host: string) => boolean; /** URL of the `origin` remote of a checkout (tests hand in their own). */ remoteUrl?: (dir: string) => Promise<string> }): DaemonExtension {
  const { adapter } = opts;
  const remoteUrl = opts.remoteUrl ?? ((dir: string) => run("git", ["remote", "get-url", "origin"], { cwd: dir, timeoutMs: 10_000 }));
  // the daemon's own reads and merges (an agent following its pull request): the same adapter as the panel, no second client
  const checksOf = (list: PrCheck[]) => list.map((c) => ({ name: c.name, status: c.skipped ? ("skipped" as const) : c.status }));
  const pullRequests: PullRequestAccess = {
    mergeMethods: adapter.capabilities.mergeMethods,
    numberOf: (url) => opts.prNumber(url),
    async status(dir, number) {
      const av = await adapter.available();
      if (!av.ok) throw new Error(av.reason);
      const pr = await adapter.detail(dir, number);
      return {
        number: pr.number, url: pr.url, state: pr.state, draft: pr.draft, head: pr.head, base: pr.base,
        checks: checksOf(pr.checks), mergeable: pr.mergeable, approvals: pr.approvals,
        ...(pr.headSha ? { headSha: pr.headSha } : {}), ...(pr.mergeState ? { mergeState: pr.mergeState } : {}),
        files: pr.files.map((f) => f.path), filesComplete: pr.filesComplete === true,
      };
    },
    async glance(dir, number) { // polled: a forge that is not signed in says so by failing
      const pr = await (adapter.glance ?? adapter.detail).call(adapter, dir, number);
      return { number: pr.number, title: pr.title, url: pr.url, state: pr.state, draft: pr.draft, head: pr.head, checks: checksOf(pr.checks), mergeable: pr.mergeable, ...(pr.headSha ? { headSha: pr.headSha } : {}), ...(pr.mergeState ? { mergeState: pr.mergeState } : {}) };
    },
    async merge(dir, number, method, sha) {
      if (!adapter.capabilities.mergeMethods.includes(method)) throw new Error(`merge method "${method}" is not available`);
      await adapter.merge(dir, number, method, sha);
    },
    ...(adapter.allowedMethods ? { allowedMethods: (dir: string) => adapter.allowedMethods!(dir) } : {}),
  };
  const ci: CiAccess | undefined = adapter.ci && {
    ...adapter.ci,
    async place(dir) {
      const at = parseRemote(await remoteUrl(dir).catch(() => "")); // no origin: on no forge
      return at && opts.ownsHost(at.host) ? `${at.host}/${at.path}`.toLowerCase() : undefined;
    },
  };
  const admin = (req: ExtRequest, what: string) => {
    if (req.user.role !== "admin") throw new Error(`only an admin can ${what}`);
  };
  return defineExtension({
    id: opts.id,
    name: opts.name,
    version: opts.version,
    description: opts.description,
    activate(ctx) {
      return {
        pullRequests,
        ...(ci ? { ci } : {}),
        ...(adapter.issues ? { issues: (dir: string, label: string) => adapter.issues!(dir, label) } : {}),
        settings: [{ key: `${opts.id}.pollSeconds`, label: `Rafraîchissement de ${opts.name}`, description: "Entre deux relectures des demandes, tant que l'onglet est visible.", details: "Chaque relecture compte dans les limites de débit de l'API : un intervalle trop court les épuise.", category: opts.name, scopes: ["application", "user"], type: "number", default: 30, min: 10, max: 600, unit: "s" }],
        handlers: {
          // which of the page's repositories are on this forge: its entry is only offered when there is one. Nothing leaves the machine
          async hosted(_data, req) {
            const repos = req.repos();
            const on = await Promise.all(repos.map(async (r) => {
              const host = parseRemote(await remoteUrl(r.path).catch(() => ""))?.host; // no `origin`: on no forge
              return host && opts.ownsHost(host) ? r.id : undefined;
            }));
            req.reply("hosted", { repos: on.filter((id) => id !== undefined), of: repos.map((r) => r.id) });
          },
          async list(data, req) {
            const { repo, state, count } = ListReq.parse(data);
            const av = await adapter.available();
            if (!av.ok) return req.reply("unavailable", { repo, reason: av.reason });
            const dir = repoDir(req, repo);
            // `count`: only to say how many there are in another repository, which may not be on this forge at all: no error to show for it
            const prs = await adapter.list(dir, state).catch((e) => { if (count) return undefined; throw e; });
            if (!prs) return;
            req.reply("list", { repo, state, prs, capabilities: adapter.capabilities, canAdmin: req.user.role === "admin" });
          },
          async detail(data, req) {
            const { repo, number } = Num.parse(data);
            req.reply("detail", { repo, pr: await adapter.detail(repoDir(req, repo), number) });
          },
          async diff(data, req) {
            const { repo, number } = Num.parse(data);
            const text = await adapter.diff(repoDir(req, repo), number);
            req.reply("diff", { repo, number, text: text.slice(0, MAX_DIFF), truncated: text.length > MAX_DIFF });
          },
          async comment(data, req) {
            const { repo, number, body } = CommentReq.parse(data);
            await adapter.comment(repoDir(req, repo), number, signed(body, req));
            req.reply("done", { repo, number, action: "comment" });
          },
          async inline(data, req) {
            const { repo, number, body, path, line, side } = InlineReq.parse(data);
            await adapter.inline(repoDir(req, repo), number, { path, line, side, body: signed(body, req) });
            req.reply("done", { repo, number, action: "inline" });
          },
          async review(data, req) {
            const { repo, number, verdict, body } = ReviewReq.parse(data);
            if (verdict === "request_changes" && !adapter.capabilities.requestChanges) throw new Error("this forge has no \"request changes\": leave a comment");
            if (verdict !== "approve" && !body) throw new Error("a comment is required");
            await adapter.review(repoDir(req, repo), number, { verdict, body: body ? signed(body, req) : "" });
            req.reply("done", { repo, number, action: verdict });
          },
          async merge(data, req) {
            admin(req, "merge a pull request");
            const { repo, number, method } = MergeReq.parse(data);
            if (!adapter.capabilities.mergeMethods.includes(method)) throw new Error(`merge method "${method}" is not available`);
            const dir = repoDir(req, repo);
            // a pull request made from a Maalem session goes through the same checks gate and audit as the Delivery view
            const delivery = req.delivery(repo, (await adapter.detail(dir, number)).head);
            delivery.check();
            await adapter.merge(dir, number, method);
            delivery.record("merge", `#${number} (${method})`);
            ctx.log(`${req.user.name} merged #${number} (${method}) in ${repo}`);
            req.reply("done", { repo, number, action: "merge" });
          },
          async close(data, req) {
            admin(req, "close a pull request");
            const { repo, number } = Num.parse(data);
            const dir = repoDir(req, repo);
            const delivery = req.delivery(repo, (await adapter.detail(dir, number)).head);
            await adapter.close(dir, number);
            delivery.record("close", `#${number}`);
            ctx.log(`${req.user.name} closed #${number} in ${repo}`);
            req.reply("done", { repo, number, action: "close" });
          },
        },
      };
    },
  });
}
