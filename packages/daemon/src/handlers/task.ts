import { forbidden, notFound } from "@maalem/protocol";
import { randomUUID } from "node:crypto";
import { can } from "../auth.js";
import { deliverOwn, mergeBranch } from "../delivery-steps.js";
import type { Handlers } from "./types.js";

/** Tasks, coordination between sessions, and delivery (commit, push, PR, merge). */
export const taskHandlers: Handlers<"task_create" | "task_update" | "task_delete" | "handoff_decide" | "contract_save" | "task_order" | "delivery_inspect" | "delivery_inspect_session" | "delivery_commit" | "delivery_push" | "delivery_pr" | "delivery_merge"> = {
  task_create(m, { app, me }) {
    const { store } = app;
    const workspace = m.workspaceId ? app.workspaceById(m.workspaceId) : undefined;
    const known = new Set(workspace ? workspace.repoIds : store.workspaces.listRepos().map((r) => r.id));
    // without a workspace one is found or made for the repositories, and making one is an admin's
    if (!workspace && !can.manageRepos(me)) throw forbidden("choose a workspace for the task");
    if (m.repoIds.some((id) => !known.has(id))) throw new Error(workspace ? "a repository of the task is not in the workspace" : "unknown repository in task scope");
    store.tasks.insertTask({ id: randomUUID().slice(0, 8), title: m.title, description: m.description ?? "", status: "open", repoIds: m.repoIds, createdAt: Date.now(), workspaceId: workspace?.id ?? app.workspaceFor(m.repoIds) });
    app.pushTasks();
  },
  task_update(m, { app }) {
    const { store } = app;
    const task = store.tasks.listTasks().find((t) => t.id === m.id);
    if (!task) throw notFound(`unknown task ${m.id}`);
    const known = new Set(task.workspaceId ? app.workspaceById(task.workspaceId).repoIds : store.workspaces.listRepos().map((r) => r.id));
    // what the task already holds stays valid: only what is added must be the workspace's
    if (m.repoIds?.some((id) => !known.has(id) && !task.repoIds.includes(id))) throw notFound("unknown repository in task scope");
    store.tasks.updateTask(m.id, { title: m.title, description: m.description, status: m.status, repoIds: m.repoIds });
    app.pushTasks();
  },
  task_delete(m, { app, me }) {
    if (!can.manageTasks(me)) throw forbidden("only an admin can delete a task");
    const task = app.store.tasks.listTasks().find((t) => t.id === m.id);
    app.store.tasks.deleteTask(m.id);
    for (const sess of app.sessions.values()) {
      if (sess.taskId !== m.id) continue;
      sess.setTask(undefined);
      sess.note("task_deleted", { by: me.id, ...(task ? { title: task.title.slice(0, 200) } : {}) });
    }
    app.pushTasks();
    app.pushHandoffs();
    app.broadcast({ t: "sessions", list: app.listSessions() });
  },
  handoff_decide(m, { app, me }) {
    const h = app.store.coordination.listHandoffs().find((x) => x.id === m.id);
    // an agent's request to act is the business of the person its session works for (or an admin), not of the target's owner
    const deciders = h?.kind === "action" ? [app.sessions.get(h.from)?.createdBy ?? "\0nobody"] : h ? [app.sessions.get(h.from)?.createdBy, h.to ? app.sessions.get(h.to)?.createdBy : undefined] : [];
    if (h && !can.decideHandoff(me, deciders))
      throw forbidden(h.kind === "action" ? "only an admin, or the person the asking session works for, can decide this request" : "only an admin, or the person who started one of the two sessions, can decide this proposal");
    // approving runs it as the approver: only someone who could do it themselves (a merge is an admin's; acting on a session, its owner's)
    if (h?.kind === "action" && m.decision === "approve") {
      try {
        app.agentControl.mayApprove(h, me);
      } catch (e) {
        throw forbidden(e instanceof Error ? e.message : String(e));
      }
    }
    app.coordinator.decide(m.id, m.decision, m.text, m.reason, me.id, (d) =>
      (app.sessions.get(d.from) ?? (d.from.includes("@") && d.to ? app.sessions.get(d.to) : undefined))?.note("handoff_decided", { handoffId: d.id, kind: d.kind, to: d.to, decision: m.decision, summary: d.summary, by: me.id, ...(m.reason ? { reason: m.reason } : {}) }),
    );
  },
  contract_save(m, { app, me }) {
    if (!app.store.tasks.listTasks().some((t) => t.id === m.taskId)) throw notFound(`unknown task ${m.taskId}`);
    if (app.store.coordination.contractVersions(m.taskId).at(-1)?.content === m.content) throw new Error("the contract did not change");
    app.coordinator.saveContract(m.taskId, m.content, m.summary ?? "", m.notify, me.id);
  },
  async task_order(m, { app, me }) {
    if (!can.manageTasks(me)) throw forbidden("only an admin can change the merge order of a task");
    if (!app.store.tasks.listTasks().some((t) => t.id === m.taskId)) throw notFound(`unknown task ${m.taskId}`);
    app.store.sessions.setTaskOrder(m.taskId, m.order);
    await app.pushDelivery(m.taskId);
  },
  async delivery_inspect(m, { app, ws }) {
    if (!app.store.tasks.listTasks().some((t) => t.id === m.taskId)) throw notFound(`unknown task ${m.taskId}`);
    await app.pushDelivery(m.taskId, ws);
  },
  async delivery_inspect_session(m, { app, ws }) {
    if (!app.sessions.has(m.session)) throw notFound(`unknown session ${m.session}`);
    await app.pushSessionDelivery(m.session, ws);
  },
  async delivery_commit(m, { app, me }) {
    await deliverOwn({ me, sess: app.sessions.get(m.session), action: "commit", mount: m.mount, extra: { message: m.message.slice(0, 300) } }, () =>
      app.delivery.commit(m.session, m.mount, m.message, { name: me.name, ...(me.email ? { email: me.email } : {}) }),
    );
  },
  async delivery_push(m, { app, me }) {
    await deliverOwn({ me, sess: app.sessions.get(m.session), action: "push", mount: m.mount, extra: m.remote ? { remote: m.remote } : {} }, (atomic) => app.delivery.push(m.session, m.mount, m.remote, atomic));
  },
  async delivery_pr(m, { app, me }) {
    await deliverOwn({ me, sess: app.sessions.get(m.session), action: "pr", mount: m.mount, extra: { title: m.title.slice(0, 200) }, gate: { checks: app.checksPolicy, override: m.override } }, (atomic, verify) =>
      app.delivery.pullRequest(m.session, m.mount, m.title, m.body, m.ignoreOrder, atomic, verify),
    );
  },
  async delivery_merge(m, { app, me }) {
    await mergeBranch({ me, sess: app.sessions.get(m.session), mount: m.mount, message: m.message, override: m.override, checks: app.checksPolicy }, (atomic, verify) =>
      app.delivery.merge(m.session, m.mount, m.message, m.ignoreOrder, { name: me.name, ...(me.email ? { email: me.email } : {}) }, atomic, verify),
    );
  },
};
