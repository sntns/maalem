import type { UserInfo } from "@maalem/protocol";
import type { App } from "./app.js";
import { Session } from "./session.js";
import { planStart, startSessions, type StartRequest } from "./start-sessions.js";

/** Plans, starts and announces the sessions of a request, for a page or a trigger. The first prompt is left to `kickOff`. */
export async function launch(app: App, m: StartRequest, me: UserInfo, titleInput?: string) {
  const { store } = app;
  const plan = await planStart(m, me, {
    tasks: () => store.tasks.listTasks(), repos: () => store.workspaces.listRepos(), recipes: () => store.governance.listRecipes(),
    workspaceById: app.workspaceById, registerRepo: app.registerRepo, defaultRepo: app.defaultRepo, provider: (id) => app.extHost.provider(id),
  }, titleInput);
  const { started } = await startSessions(plan, {
    workspaceFor: (ids) => app.workspaceFor(ids),
    insertTask: (t) => {
      store.tasks.insertTask({ ...t, description: "", status: "open", createdAt: Date.now() });
      app.pushTasks();
    },
    deleteTask: (id) => {
      store.tasks.deleteTask(id);
      app.pushTasks();
    },
    create: (o) => Session.create(o.repos, store, app.sessionServices, o.taskId, me.id, o.workspaceId, o.agent, o.raceId, undefined, o.adopt ? { id: o.adopt, carry: o.carry } : undefined),
    track: (s) => app.track(s),
    forget: (s) => app.sessions.delete(s.id),
  }).catch((err) => {
    app.broadcast({ t: "sessions", list: app.listSessions() });
    throw err;
  });
  app.broadcast({ t: "sessions", list: app.listSessions() });
  for (const sess of started) app.broadcast({ t: "events", session: sess.id, list: [...sess.events], replay: true });
  if (plan.adopt) app.pushKept(); // the kept copy says which session goes on with it
  return { plan, started };
}
