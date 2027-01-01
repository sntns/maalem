import { randomUUID } from "node:crypto";
import { applyRecipe, canUseMode, forbidden, invalid, notFound, recipeAsksInput, type AttachmentRef, type AttachmentUpload, type ClientMessage, type Recipe, type RepoInfo, type TaskInfo, type UserInfo, type WorkspaceInfo } from "@maalem/protocol";
import type { AgentProvider } from "@maalem/ext-api";
import { can } from "./auth.js";
import { DEFAULT_AGENT } from "./builtin.js";

export type StartRequest = Extract<ClientMessage, { t: "create" }>;

export interface Racer {
  agent: string;
  model?: string | undefined;
}

/** A validated request to start one session, or a race of several: everything the daemon decided, nothing started yet. */
export interface StartPlan {
  repos: RepoInfo[];
  workspace?: WorkspaceInfo | undefined;
  task?: TaskInfo | undefined;
  recipe?: Recipe | undefined;
  /** Title of a task the recipe asks to create. */
  recipeTaskTitle?: string | undefined;
  prompt?: string | undefined;
  racers: Racer[];
  isRace: boolean;
  /** Session options to set before the first prompt, the model aside (it is each racer's): the request's, else the recipe's mode. */
  options: Record<string, string | boolean>;
  /** The outside session to go on with; `carry`: with the uncommitted work of the checkout it used. */
  adopt?: string | undefined;
  carry?: boolean | undefined;
  /** Pictures and files sent with the first prompt: stored for each session that starts, then sent with it. */
  attachments?: AttachmentUpload[] | undefined;
  /** Nobody is there to start it (a trigger): the mode is set, and the prompt is not sent if it cannot be. */
  mode?: string | undefined;
}

export interface PlanDeps {
  tasks(): TaskInfo[];
  repos(): RepoInfo[];
  recipes(): Recipe[];
  workspaceById(id: string): WorkspaceInfo;
  registerRepo(path: string): Promise<RepoInfo>;
  defaultRepo: string;
  /** Whether a registered repository still has its folder. */
  isThere(repo: RepoInfo): boolean;
  provider(id: string): AgentProvider | undefined;
}

/** All the rules about what may be started, in one place. Throws a readable error when the request is not allowed. */
export async function planStart(m: StartRequest, me: UserInfo, d: PlanDeps, titleInput?: string): Promise<StartPlan> {
  const task = m.taskId ? d.tasks().find((t) => t.id === m.taskId) : undefined;
  if (m.taskId && !task) throw notFound(`unknown task ${m.taskId}`);
  const all = d.repos();
  const wsp = m.workspaceId ?? task?.workspaceId;
  const workspace = wsp ? d.workspaceById(wsp) : undefined;
  if (task?.workspaceId && workspace && task.workspaceId !== workspace.id) throw new Error("the task belongs to another workspace");
  const byId = (id: string) => all.find((r) => r.id === id) ?? (() => { throw notFound(`unknown repository ${id}`); })();
  let repos: RepoInfo[];
  if (m.repoIds?.length) {
    repos = m.repoIds.map(byId);
  } else if (m.repo) {
    // naming a folder of the machine registers it: that is managing repositories, like the registry itself
    if (!can.manageRepos(me)) throw forbidden("only an admin can start a session on a folder of the machine: pick a repository of the workspace");
    repos = [await d.registerRepo(m.repo)];
  } else if (task?.repoIds.length) {
    repos = task.repoIds.map((id) => all.find((r) => r.id === id)).filter((r): r is RepoInfo => !!r);
  } else if (workspace?.repoIds.length) {
    repos = workspace.repoIds.map(byId);
  } else if (d.defaultRepo) {
    repos = [await d.registerRepo(d.defaultRepo)];
  } else {
    throw new Error(workspace ? "this workspace has no repository yet: add one first" : "choose a workspace and at least one repository");
  }
  if (new Set(repos.map((r) => r.id)).size !== repos.length) throw new Error("a repository can only be mounted once per session");
  if (workspace && repos.some((r) => !workspace.repoIds.includes(r.id))) throw new Error("a repository of the session is not in the workspace");
  const gone = repos.filter((r) => !d.isThere(r));
  if (gone.length) throw notFound(`${gone.map((r) => `the folder of "${r.name}" is not on this machine any more (${r.path})`).join("; ")}: an admin can give its new place in the workspace's settings`);
  // without a workspace one is found or made for the repositories, and making one is an admin's
  if (!workspace && !can.manageRepos(me)) throw forbidden("choose a workspace");
  // a recipe of this workspace supplies what the request leaves out (agent, model, mode, prompt, task)
  const recipe = m.recipeId ? d.recipes().find((r) => r.id === m.recipeId) : undefined;
  if (m.recipeId && (!recipe || recipe.workspaceId !== workspace?.id)) throw notFound("unknown recipe for this workspace");
  if (recipe && recipeAsksInput(recipe) && !m.input?.trim()) throw new Error(`the recipe "${recipe.name}" needs an input (what to do)`);
  if (recipe?.mode && !canUseMode(recipe.mode, can.manageRepos(me))) throw forbidden("only an admin can start a recipe whose agent acts without asking");
  const applied = recipe ? applyRecipe(recipe, m.input, titleInput ?? m.input) : {};
  const prompt = m.prompt?.trim() ? m.prompt : applied.prompt;
  if (m.racers && !prompt?.trim()) throw new Error("a race needs a prompt: every racer gets the same one");
  // options picked before the first prompt win over the recipe's; the model belongs to each racer
  const { model: askedModel, ...asked } = m.options ?? {};
  if (asked.mode !== undefined && !canUseMode(String(asked.mode), can.manageRepos(me))) throw forbidden("only an admin can start a session in a mode that acts without asking");
  const options: Record<string, string | boolean> = { ...(recipe?.mode ? { mode: recipe.mode } : {}), ...asked };
  const model = typeof askedModel === "string" && askedModel ? askedModel : (recipe?.model as string | undefined);
  const racers: Racer[] = m.racers ? m.racers.map((r) => ({ ...r })) : [{ agent: m.agent ?? recipe?.agent ?? DEFAULT_AGENT, model }];
  if (m.racers && model) for (const r of racers) r.model ??= model;
  for (const r of racers) {
    const provider = d.provider(r.agent);
    if (!provider) throw new Error(`unknown agent "${r.agent}" (is its extension enabled?)`);
    const av = await provider.availability?.();
    if (av && !av.ok) throw new Error(`${provider.label} is not available: ${av.reason}`);
  }
  if (m.carry && !m.adopt) throw invalid("only a session that is adopted can bring its uncommitted work along");
  if (m.adopt) {
    if (!can.manageRepos(me)) throw forbidden("only an admin can adopt a session kept outside Maalem (it carries the context of another project)");
    if (m.racers) throw new Error("a race cannot adopt a session");
    if (!d.provider(racers[0]!.agent)?.history) throw new Error(`the agent "${racers[0]!.agent}" cannot adopt sessions`);
  }
  return { repos, workspace, task, recipe, recipeTaskTitle: task ? undefined : applied.taskTitle, prompt, racers, isRace: Boolean(m.racers), options, adopt: m.adopt, carry: m.carry, ...(m.attachments?.length ? { attachments: m.attachments } : {}) };
}

/** What a started session must offer for the follow-up (model, mode, first prompt). */
export interface StartedSession {
  id: string;
  state: string;
  /** `grant`: a person chose it (see `Session.setConfigOption`). */
  setConfigOption(configId: string, value: string | boolean, grant?: { by: string; via: "create" }): Promise<void>;
  note(kind: "error", data: { message: string }): void;
  prompt(text: string, onAccepted: undefined, by: string, origin: undefined, attachments?: AttachmentRef[], via?: { onBehalfOf: string; hop: number }): Promise<void>;
  saveAttachments(uploads: readonly AttachmentUpload[] | undefined): Promise<AttachmentRef[]>;
  close(removeTree: boolean): Promise<void>;
}

export interface StartDeps<S extends StartedSession> {
  workspaceFor(repoIds: string[]): string;
  insertTask(t: { id: string; title: string; workspaceId: string; repoIds: string[] }): void;
  deleteTask(id: string): void;
  create(o: { repos: RepoInfo[]; taskId?: string | undefined; workspaceId: string; agent: string; raceId?: string | undefined; adopt?: string | undefined; carry?: boolean | undefined }): Promise<S>;
  /** Registers a session with the daemon (listeners, list) as soon as it exists. */
  track(s: S): void;
  /** Forgets a session that was started and then discarded. */
  forget(s: S): void;
}

/** Starts the planned sessions. A race is all or nothing: if one racer fails, the ones already started (and the task made for them) are removed. */
export async function startSessions<S extends StartedSession>(plan: StartPlan, d: StartDeps<S>): Promise<{ started: S[]; workspaceId: string; taskId?: string; madeTask?: string }> {
  const raceId = plan.isRace ? randomUUID().slice(0, 8) : undefined;
  const workspaceId = plan.workspace?.id ?? d.workspaceFor(plan.repos.map((r) => r.id));
  const started: S[] = [];
  let madeTask: string | undefined;
  if (plan.recipeTaskTitle) {
    madeTask = randomUUID().slice(0, 8);
    d.insertTask({ id: madeTask, title: plan.recipeTaskTitle, workspaceId, repoIds: plan.repos.map((r) => r.id) });
  }
  const taskId = plan.task?.id ?? madeTask;
  try {
    for (const r of plan.racers) {
      const s = await d.create({ repos: plan.repos, taskId, workspaceId, agent: r.agent, raceId, adopt: plan.adopt, carry: plan.carry });
      started.push(s);
      d.track(s);
    }
  } catch (err) {
    for (const s of started) {
      await s.close(true).catch(() => {});
      d.forget(s);
    }
    if (madeTask) d.deleteTask(madeTask);
    throw err;
  }
  return { started, workspaceId, ...(taskId ? { taskId } : {}), ...(madeTask ? { madeTask } : {}) };
}

/**
 * The model, the other options (the mode last), then the first prompt (as `by`), on every session that came up idle. Errors of the
 * options are noted in the log, the prompt's are returned. `grantBy`: the person who chose the mode, which makes it their grant; an
 * agent starting a session passes none, so its mode is nobody's grant.
 */
export function kickOff<S extends StartedSession>(started: S[], plan: StartPlan, by: string, fail: (e: unknown) => void, grantBy?: string, via?: { onBehalfOf: string; hop: number }): void {
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
  started.forEach((sess, i) => {
    if (sess.state !== "idle") return;
    const model = plan.racers[i]?.model;
    const { mode: chosen, ...others } = plan.options;
    const mode = plan.mode ?? chosen;
    const set = (id: string, value: string | boolean, what: string, grant?: { by: string; via: "create" }) =>
      sess.setConfigOption(id, value, grant).then(() => true, (e) => {
        sess.note("error", { message: `could not select the ${what} "${String(value)}": ${msg(e)}` });
        return false;
      });
    const go = async () => {
      if (model) await set("model", model, "model");
      for (const [id, value] of Object.entries(others)) await set(id, value, `option ${id}`);
      // the person who starts it chooses the mode (theirs or their recipe's, checked by `planStart`): a grant in their name
      const ok = mode === undefined || (await set("mode", mode, "mode", grantBy ? { by: grantBy, via: "create" } : undefined));
      // a session nobody started must not run in whatever mode it happens to be in
      if (plan.mode !== undefined && !ok) return;
      if (plan.prompt || plan.attachments?.length) await sess.prompt(plan.prompt ?? "", undefined, by, undefined, await sess.saveAttachments(plan.attachments), via);
    };
    go().catch(fail);
  });
}
