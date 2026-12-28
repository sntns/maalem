import type { Recipe, RecipeTrigger } from "@maalem/protocol";

/** A recipe as the form holds it: every field a string, the trigger spread out. */
export function draftOf(r?: Recipe) {
  const t = r?.trigger;
  return {
    name: r?.name ?? "", description: r?.description ?? "", agent: r?.agent ?? "", model: r?.model ?? "", mode: r?.mode ?? "", prompt: r?.prompt ?? "", taskTitle: r?.taskTitle ?? "",
    trigger: (t?.kind ?? "") as "" | RecipeTrigger["kind"],
    time: t?.kind === "schedule" ? t.time : "09:00",
    day: t?.kind === "schedule" && t.day !== undefined ? String(t.day) : "",
    label: t?.kind === "issue" ? t.label : "",
  };
}

/** What is sent to the daemon: empty fields left out. */
export function recipeOfDraft(d: ReturnType<typeof draftOf>) {
  const trigger: RecipeTrigger | undefined =
    d.trigger === "schedule" ? { kind: "schedule", time: d.time, ...(d.day ? { day: Number(d.day) } : {}) } : d.trigger === "issue" ? { kind: "issue", label: d.label.trim() } : undefined;
  return {
    name: d.name.trim(),
    ...(d.description.trim() ? { description: d.description.trim() } : {}),
    ...(d.agent ? { agent: d.agent } : {}),
    ...(d.model.trim() ? { model: d.model.trim() } : {}),
    ...(d.mode.trim() ? { mode: d.mode.trim() } : {}),
    ...(d.prompt.trim() ? { prompt: d.prompt } : {}),
    ...(d.taskTitle.trim() ? { taskTitle: d.taskTitle.trim() } : {}),
    ...(trigger ? { trigger } : {}),
  };
}
