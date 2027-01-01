import { existsSync } from "node:fs";
import { forbidden, notFound } from "@maalem/protocol";
import { can } from "../auth.js";
import type { CiTarget } from "../ci.js";
import { errMsg } from "../session-emit.js";
import type { Call, Handlers } from "./types.js";

type Asked = { repo?: string; session?: string; url?: string; number?: number };

/** A repository by its id, or those of a session, where the pull request is told by its address. */
function targetOf(m: Asked, { app, s }: Call): CiTarget {
  if (m.session !== undefined) {
    const found = m.url ? app.extHost.pullRequest(m.url) : undefined;
    if (!found) throw notFound("this is not a pull request of a known forge");
    return { dirs: [...new Set(s.mounts.map((x) => x.repoRoot))], number: found.number, url: m.url };
  }
  if (m.repo === undefined) throw notFound("which repository?");
  return { dirs: [app.repoById(m.repo).path], ...(m.number ? { number: m.number } : {}) };
}

/** What the forges run (their CI). Reading is open to everyone, like the pull requests. */
export const ciHandlers: Handlers<"ci_list" | "ci_run" | "ci_log" | "ci_rerun"> = {
  async ci_list(m, { app, reply }) {
    reply({ t: "ci_list", id: m.id, workspaceId: m.workspaceId, list: await app.ci.list(app.workspaceById(m.workspaceId).repoIds.flatMap((id) => app.store.workspaces.listRepos().filter((r) => r.id === id && existsSync(r.path)))) });
  },
  async ci_run(m, c) {
    try {
      c.reply({ t: "ci_run", id: m.id, run: await c.app.ci.run(targetOf(m, c)) });
    } catch (e) {
      c.reply({ t: "ci_run", id: m.id, error: errMsg(e) });
    }
  },
  async ci_log(m, c) {
    try {
      c.reply({ t: "ci_log", id: m.id, text: await c.app.ci.log(targetOf(m, c), m.job, m.step) });
    } catch (e) {
      c.reply({ t: "ci_log", id: m.id, error: errMsg(e) });
    }
  },
  async ci_rerun(m, c) {
    // a job can deploy, and it runs with the machine's account
    if (!can.merge(c.me)) throw forbidden("only an admin can run the CI again");
    try {
      const run = await c.app.ci.rerun(targetOf(m, c));
      const owner = m.session !== undefined ? c.s : run.url ? c.app.sessionOfPull(run.url) : undefined;
      owner?.note("delivery", { action: "rerun", by: c.me.id, ...(run.number ? { message: `#${run.number}` } : {}) });
      c.reply({ t: "ci_run", id: m.id, run });
    } catch (e) {
      c.reply({ t: "ci_run", id: m.id, error: errMsg(e) });
    }
  },
};
