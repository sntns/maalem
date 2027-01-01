import type { AgentCheckStep, ClientMessage, SearchHit } from "@maalem/protocol";
import { t } from "@/i18n";
import type { createRpc } from "@/lib/rpc";

/** Long requests to the daemon's machine that answer with one later message: try an agent, clone a repository, search code. */
export function createMachine(d: { send: (m: ClientMessage) => void; rpc: ReturnType<typeof createRpc> }) {
  const { send, rpc } = d;
  /** Try an agent on the daemon's machine; `withReply` also sends it one short message. Admin only. */
  type AgentCheckOut = { ok: boolean; steps: AgentCheckStep[]; reply?: string; error?: string };
  function checkAgent(agent: string, withReply: boolean) {
    const id = rpc.id("c");
    return rpc.expect<AgentCheckOut>(id, 150_000, { ok: false, steps: [], error: t("store.testExpired") }, () => send({ t: "agent_check", id, agent, withReply }));
  }
  /** The name and email an agent's account on the daemon's machine suggests (admin only); empty when it says nothing. */
  function accountHint() {
    const id = rpc.id("a");
    return rpc.expect<{ name?: string; email?: string }>(id, 4000, {}, () => send({ t: "account_hint", id }));
  }
  /** Clone a remote repository on the daemon's machine and add it to a workspace. */
  function cloneRepo(url: string, workspaceId?: string) {
    // the answer repeats the url, so the url is the key
    return rpc.expect<{ repoId?: string; error?: string }>(url, 310_000, { error: t("store.cloneExpired") }, () => send({ t: "repo_clone", url, ...(workspaceId ? { workspaceId } : {}) }));
  }
  /** Give a repository whose folder is gone another one, or a new clone (admin only). `unsure`: nothing was done, `path` does not look like it. */
  function relocateRepo(id: string, to: { path?: string; url?: string; anyway?: boolean }) {
    return rpc.expect<{ path?: string; unsure?: true; error?: string }>(`place:${id}`, 310_000, { error: t("store.cloneExpired") }, () => send({ t: "repo_relocate", id, anyway: false, ...to }));
  }
  /** Text search in the selected session's worktree, or in a repository's checkout. Resolves with the daemon's answer (an error is in the result). */
  type SearchOptsIn = { id: string; query: string; regex: boolean; caseSensitive: boolean; wholeWord: boolean; include: string; exclude: string };
  function search(scope: { session: string } | { repo: string }, o: Omit<SearchOptsIn, "id">) {
    const id = rpc.id("s");
    return rpc.expect<{ hits: SearchHit[]; truncated: boolean; error?: string }>(id, 20_000, { hits: [], truncated: false, error: t("store.searchExpired") }, () =>
      send("session" in scope ? { t: "search", session: scope.session, id, ...o } : { t: "repo_search", repo: scope.repo, id, ...o }),
    );
  }
  return { checkAgent, accountHint, cloneRepo, relocateRepo, search };
}
