import { forbidden, notFound, validateSetting } from "@maalem/protocol";
import { can } from "../auth.js";
import { turnsSeenFrom } from "../review-service.js";
import type { Handlers } from "./types.js";
import { gitPlace } from "../git-place.js";

/** People, settings, and the hand-over to extensions. */
export const teamHandlers: Handlers<"user_create" | "user_update" | "user_rotate" | "user_revoke" | "account_hint" | "setting_set" | "ext"> = {
  user_create(m, { app, me, reply }) {
    const { user, token } = app.team.create(me, m);
    app.pushUsers();
    reply({ t: "user_token", userId: user.id, name: user.name, token });
  },
  user_update(m, { app, me }) {
    app.team.update(me, m.id, { name: m.name, email: m.email, role: m.role });
    app.pushUsers();
    const user = app.store.users.getUser(m.id)!;
    for (const [w, u] of app.who) if (u.id === m.id) app.send(w, { t: "me", user, turnsSeenFrom: turnsSeenFrom(app.store.settings.turnsSeenFrom(), user) });
  },
  user_rotate(m, { app, me, ws, reply }) {
    const token = app.team.rotate(me, m.id);
    app.dropUser(m.id, m.id === me.id ? ws : undefined);
    reply({ t: "user_token", userId: m.id, name: app.store.users.getUser(m.id)!.name, token });
  },
  user_revoke(m, { app, me }) {
    app.team.revoke(me, m.id);
    app.dropUser(m.id);
    app.pushUsers();
  },
  async account_hint(m, { app, me, reply }) {
    if (!can.manageTeam(me)) throw forbidden("only an admin can read the account of the machine's agents");
    for (const p of app.extHost.providers()) {
      const found = await p.account?.().catch(() => undefined); // only a suggestion: an unreadable one is none
      if (found?.name || found?.email) return reply({ t: "account_hint", id: m.id, ...(found.name ? { name: found.name } : {}), ...(found.email ? { email: found.email } : {}) });
    }
    reply({ t: "account_hint", id: m.id });
  },
  setting_set(m, { app, me }) {
    const def = app.settingSchema().find((d) => d.key === m.key);
    if (!def) throw notFound(`unknown setting ${m.key}`);
    if (!def.scopes.includes(m.scope)) throw new Error(`${m.key} cannot be set at the ${m.scope} scope`);
    if (m.scope !== "user" && !can.manageRepos(me)) throw forbidden("only an admin can change application and workspace settings");
    let owner = "";
    if (m.scope === "user") owner = me.id;
    if (m.scope === "workspace") owner = app.workspaceById(m.workspaceId ?? "").id;
    app.store.settings.setSetting(m.scope, owner, m.key, m.value === null ? null : validateSetting(def, m.value));
    app.pushSettings(m.scope === "user" ? { user: me.id } : undefined);
  },
  async ext(m, { app, me, ws }) {
    const scope = app.scopes.get(ws);
    const inScope = (workspaceId: string | undefined) => scope === undefined || (workspaceId !== undefined && workspaceId === scope);
    const workspace = scope ? app.store.workspaces.listWorkspaces().find((w) => w.id === scope) : undefined;
    await app.extHost.handle(m.ext, m.type, m.data, {
      user: me,
      ...(scope !== undefined ? { workspaceId: scope } : {}),
      reply: (type, data) => app.send(ws, { t: "ext", ext: m.ext, type, data }),
      repos: () => app.store.workspaces.listRepos().filter((r) => scope === undefined || workspace?.repoIds.includes(r.id)).map((r) => ({ id: r.id, name: r.name, path: r.path })),
      sessionDirs: (id) => {
        const s = app.sessions.get(id);
        return s && inScope(s.workspaceId) ? app.sessionDirs(s) : [];
      },
      delivery: (repoId, branch) => {
        // whatever workspace the page shows: the rules of a branch are those of the session that made it, wherever it lives
        // (another registered folder of the same git repository lists the same pull requests)
        const all = [...app.sessions.values()].flatMap((s) => s.mounts.filter((x) => x.branch === branch).map((mount) => ({ owner: s, mount })));
        const common = () => gitPlace(app.repoById(repoId).path)?.common;
        const { owner, mount } = all.find((x) => x.mount.repoId === repoId) ?? all.find((x) => { const at = common(); return !!at && gitPlace(x.mount.repoRoot)?.common === at; }) ?? {};
        return {
          check() {
            app.checksPolicy.admitForgeLanding(owner, mount?.name ?? "");
          },
          record(action, detail) {
            owner?.note("delivery", { action, ...(mount ? { mount: mount.name } : {}), by: me.id, forge: m.ext, ...(detail ? { message: detail.slice(0, 300) } : {}) });
          },
        };
      },
    });
  },
};
