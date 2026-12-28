/**
 * A recipe: a named starting point for a session, shared by a whole workspace. An admin writes it once
 * (agent, model, mode, first prompt, optionally a task to open); anyone starts a configured session from it in one click.
 * `{{input}}` in the prompt or the task title is replaced by what the person types when they use it.
 */
export interface Recipe {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  agent?: string;
  model?: string;
  /** A permission mode of the agent (e.g. "plan"). `bypassPermissions` and `auto` are only honoured for admins. */
  mode?: string;
  prompt?: string;
  /** When set, using the recipe also opens a task with this title and attaches the session to it. */
  taskTitle?: string;
  createdBy?: string;
  createdAt: number;
  /** When set, the daemon starts the recipe by itself. */
  trigger?: RecipeTrigger;
  /** The admin who set the trigger: its sessions are theirs. */
  triggerBy?: string;
}

/**
 * What makes a recipe start by itself: a time of the day (of the week with `day`, 0 = Sunday) in the daemon's local time,
 * or an open issue of a workspace repository carrying `label`. Such a session never runs in an unattended mode.
 */
export type RecipeTrigger = { kind: "schedule"; time: string; day?: number | undefined } | { kind: "issue"; label: string };

export const TRIGGER_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The latest occurrence of a schedule at or before `now`, in local time. */
export function lastDue(t: { time: string; day?: number | undefined }, now: number): number {
  const [h, m] = t.time.split(":").map(Number) as [number, number];
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (t.day !== undefined) d.setDate(d.getDate() - ((d.getDay() - t.day + 7) % 7));
  if (d.getTime() > now) d.setDate(d.getDate() - (t.day === undefined ? 1 : 7));
  return d.getTime();
}

/** Why this trigger cannot be put on this recipe; undefined when it can. */
export function triggerProblem(r: Pick<Recipe, "prompt" | "taskTitle" | "mode">, t: RecipeTrigger): string | undefined {
  if (isUnattendedMode(r.mode)) return "a recipe that starts by itself cannot use a mode where the agent acts without asking";
  if (t.kind === "schedule" && recipeAsksInput(r)) return `a scheduled recipe has nobody to type its ${INPUT_PLACEHOLDER}`;
  if (t.kind === "schedule" && !r.prompt?.trim()) return "a scheduled recipe needs a prompt";
  return undefined;
}

export const INPUT_PLACEHOLDER = "{{input}}";
/** Modes that make the agent act without asking: admins only, whoever wrote the recipe. */
export const UNATTENDED_MODES = ["bypassPermissions", "auto"];
/** Is this permission mode one where the agent acts without asking? */
export const isUnattendedMode = (mode: unknown): boolean => typeof mode === "string" && UNATTENDED_MODES.includes(mode);
/** May this person use the mode? Unattended modes are for admins (the daemon decides; the UI only hides what would be refused). */
/** How freely a mode lets the agent act without asking: 0 for every mode that asks; bypassPermissions above auto (which still has a classifier). */
export const unattendedRank = (mode: unknown): number => (mode === "bypassPermissions" ? 2 : mode === "auto" ? 1 : 0);

export const canUseMode = (mode: unknown, isAdmin: boolean): boolean => isAdmin || !isUnattendedMode(mode);

/** Does using this recipe need the person to type something? */
export const recipeAsksInput = (r: Pick<Recipe, "prompt" | "taskTitle">) => (r.prompt ?? "").includes(INPUT_PLACEHOLDER) || (r.taskTitle ?? "").includes(INPUT_PLACEHOLDER);

const fill = (text: string, input: string) => text.split(INPUT_PLACEHOLDER).join(input.trim());

/**
 * What a recipe starts: the first prompt and the task title, with the person's input put in place.
 * Input given to a recipe that has no placeholder is appended to the prompt rather than lost.
 */
export function applyRecipe(r: Pick<Recipe, "prompt" | "taskTitle">, input = "", titleInput = input): { prompt?: string; taskTitle?: string } {
  const extra = input.trim();
  const holds = recipeAsksInput(r);
  let prompt = r.prompt ? fill(r.prompt, extra) : undefined;
  if (!holds && extra) prompt = prompt ? `${prompt}\n\n${extra}` : extra;
  const taskTitle = r.taskTitle ? fill(r.taskTitle, titleInput).trim().slice(0, 200) : undefined;
  return { ...(prompt ? { prompt } : {}), ...(taskTitle ? { taskTitle } : {}) };
}
