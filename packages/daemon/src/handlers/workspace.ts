import { conflict, forbidden, invalid, limit, notFound, triggerProblem, type ClientMessage, type Recipe } from "@maalem/protocol";
import type { App } from "../app.js";
import { randomUUID } from "node:crypto";
import { can } from "../auth.js";
import { branchOf, listCheckout, listDirs, readConfined } from "../browse.js";
import { checkAgent } from "../agentcheck.js";
import { cloneRepo } from "../clone.js";
import { searchCheckout } from "../search.js";
import type { Handlers } from "./types.js";

/** Repositories and workspaces: registering, naming, composing. Mostly admin-only. */
export const workspaceHandlers: Handlers<"dir_list" | "agent_check" | "repo_clone" | "repo_relocate" | "repo_files" | "repo_search" | "repo_file" | "repo_add" | "repo_remove" | "workspace_create" | "workspace_rename" | "workspace_delete" | "workspace_add_repo" | "workspace_remove_repo" | "rule_add" | "rule_delete" | "check_add" | "check_delete" | "recipe_add" | "recipe_update" | "recipe_delete"> = {
  async dir_list(m, { me, reply }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can browse folders to register repositories");
    reply({ t: "dir_list", ...(await listDirs(m.path)) });
  },
  async agent_check(m, { app, me, reply }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can test an agent");
    const provider = app.extHost.provider(m.agent);
    if (!provider) throw notFound(`unknown agent: ${m.agent}`);
    reply({ t: "agent_check_result", id: m.id, agent: m.agent, ...(await checkAgent(provider, { withReply: m.withReply })) });
  },
  async repo_clone(m, { app, me, reply }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can clone repositories");
    if (m.workspaceId) app.workspaceById(m.workspaceId);
    try {
      const repo = await app.registerRepo(await cloneRepo(app.store.dataDir, m.url));
      if (m.workspaceId) app.workspaces.addRepo(m.workspaceId, repo.id);
      reply({ t: "clone_result", url: m.url, repoId: repo.id });
    } catch (e) {
      reply({ t: "clone_result", url: m.url, error: e instanceof Error ? e.message : String(e) });
    }
  },
  async repo_relocate(m, { app, me, reply }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can change the folder of a repository");
    try {
      const { url } = m;
      const to = m.path ?? (url ? () => cloneRepo(app.store.dataDir, url) : undefined);
      if (!to) throw new Error("give a folder or an address to clone");
      reply({ t: "repo_relocated", id: m.id, ...(await app.moveRepo(m.id, to, m.anyway)) });
    } catch (e) {
      reply({ t: "repo_relocated", id: m.id, error: e instanceof Error ? e.message : String(e) });
    }
  },
  async repo_files(m, { app, reply }) {
    const r = app.repoById(m.repo);
    const [list, branch] = await Promise.all([listCheckout(r.path), branchOf(r.path)]);
    reply({ t: "repo_files", repo: r.id, ...list, ...(branch ? { branch } : {}) });
  },
  async repo_search(m, { app, reply }) {
    const r = app.repoById(m.repo);
    reply({ t: "search_result", id: m.id, ...(await searchCheckout(r.path, m)) });
  },
  async repo_file(m, { app, reply }) {
    const r = app.repoById(m.repo);
    reply({ t: "repo_file", repo: r.id, path: m.path, ...(await readConfined(r.path, m.path)) });
  },
  async repo_add(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can register repositories");
    await app.registerRepo(m.path);
    app.pushRepos();
  },
  repo_remove(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can remove repositories");
    try {
      app.store.workspaces.deleteRepo(m.id);
    } catch {
      throw new Error("this repository is used by a session: remove the session first");
    }
    app.pushRepos();
    app.pushTasks();
  },
  workspace_create(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can create workspaces");
    app.workspaces.create(m.name);
  },
  workspace_rename(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can rename workspaces");
    app.workspaces.rename(m.id, m.name);
  },
  rule_add(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can set approval rules");
    app.workspaceById(m.workspaceId);
    const mine = app.store.governance.listRules().filter((r) => r.workspaceId === m.workspaceId);
    if (mine.length >= 50) throw limit("too many rules in this workspace (50)");
    if (mine.some((r) => r.tool === m.tool && r.scope === m.scope && r.action === m.action)) throw conflict("this rule already exists");
    app.store.governance.addRule({ id: randomUUID().slice(0, 8), workspaceId: m.workspaceId, tool: m.tool, scope: m.scope, action: m.action, ...(m.note ? { note: m.note } : {}), createdBy: me.id, createdAt: Date.now() });
    app.pushRules();
  },
  recipe_add(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can write recipes");
    app.workspaceById(m.workspaceId);
    if (app.store.governance.listRecipes().filter((r) => r.workspaceId === m.workspaceId).length >= 30) throw limit("too many recipes in this workspace (30)");
    const id = randomUUID().slice(0, 8);
    app.store.governance.addRecipe(checkedRecipe(app, m, { id, workspaceId: m.workspaceId, createdBy: me.id, createdAt: Date.now() }));
    app.store.governance.setRecipeTrigger(id, m.trigger, me.id, Date.now());
    app.pushRecipes();
  },
  recipe_update(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can write recipes");
    const old = app.store.governance.listRecipes().find((r) => r.id === m.id);
    if (!old) throw notFound("unknown recipe");
    app.store.governance.updateRecipe(checkedRecipe(app, m, { id: old.id, workspaceId: old.workspaceId, createdAt: old.createdAt }));
    // an unchanged trigger keeps its memory (when it last ran): editing the prompt must not fire it again
    if (JSON.stringify(old.trigger) !== JSON.stringify(m.trigger)) app.store.governance.setRecipeTrigger(old.id, m.trigger, me.id, Date.now());
    app.pushRecipes();
  },
  recipe_delete(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can write recipes");
    if (!app.store.governance.listRecipes().some((r) => r.id === m.id)) throw notFound("unknown recipe");
    app.store.governance.deleteRecipe(m.id);
    app.pushRecipes();
  },
  rule_delete(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can set approval rules");
    if (!app.store.governance.listRules().some((r) => r.id === m.id)) throw notFound("unknown rule");
    app.store.governance.deleteRule(m.id);
    app.pushRules();
  },
  check_add(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can define checks (they run commands on this machine)");
    app.workspaceById(m.workspaceId);
    const mine = app.store.governance.listChecks().filter((c) => c.workspaceId === m.workspaceId);
    if (mine.length >= 20) throw limit("too many checks in this workspace (20)");
    if (mine.some((c) => c.name === m.name)) throw new Error(`a check named "${m.name}" already exists`);
    app.store.governance.addCheck({ id: randomUUID().slice(0, 8), workspaceId: m.workspaceId, name: m.name, command: m.command, createdBy: me.id, createdAt: Date.now() });
    app.pushChecks();
  },
  check_delete(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can define checks");
    if (!app.store.governance.listChecks().some((c) => c.id === m.id)) throw notFound("unknown check");
    app.store.governance.deleteCheck(m.id);
    app.pushChecks();
  },
  workspace_delete(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can delete workspaces");
    app.workspaces.delete(m.id);
  },
  async workspace_add_repo(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can change a workspace's repositories");
    app.workspaces.byId(m.id);
    const repo = m.path ? await app.registerRepo(m.path) : app.store.workspaces.listRepos().find((r) => r.id === m.repoId);
    if (!repo) throw new Error("give a repository id or a folder path");
    app.workspaces.addRepo(m.id, repo.id);
  },
  workspace_remove_repo(m, { app, me }) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can change a workspace's repositories");
    app.workspaces.removeRepo(m.id, m.repoId);
  },
};

type RecipeRequest = Extract<ClientMessage, { t: "recipe_add" | "recipe_update" }>;

/** The recipe a request describes, once everything it says was found acceptable. */
function checkedRecipe(app: App, m: RecipeRequest, base: Pick<Recipe, "id" | "workspaceId" | "createdAt" | "createdBy">): Recipe {
  const others = app.store.governance.listRecipes().filter((r) => r.workspaceId === base.workspaceId && r.id !== base.id);
  if (others.some((r) => r.name.toLowerCase() === m.name.toLowerCase())) throw conflict("a recipe with this name already exists");
  if (m.agent && !app.extHost.provider(m.agent)) throw new Error(`unknown agent "${m.agent}" (is its extension enabled?)`);
  if (!m.prompt?.trim() && !m.taskTitle?.trim() && !m.agent && !m.model && !m.mode) throw new Error("an empty recipe does nothing: set an agent, a model, a mode, a prompt or a task");
  const recipe: Recipe = {
    ...base, name: m.name,
    ...(m.description ? { description: m.description } : {}), ...(m.agent ? { agent: m.agent } : {}), ...(m.model ? { model: m.model } : {}),
    ...(m.mode ? { mode: m.mode } : {}), ...(m.prompt?.trim() ? { prompt: m.prompt } : {}), ...(m.taskTitle ? { taskTitle: m.taskTitle } : {}),
  };
  const problem = m.trigger && triggerProblem(recipe, m.trigger);
  if (problem) throw invalid(problem);
  return recipe;
}
