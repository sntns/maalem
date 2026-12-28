<script setup lang="ts">
import { Plus } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { INPUT_PLACEHOLDER as PLACEHOLDER, triggerProblem, TRIGGER_TIME, type Recipe } from "@maalem/protocol";
import AgentSelect from "./AgentSelect.vue";
import SelectMenu from "./SelectMenu.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { draftOf, recipeOfDraft } from "@/lib/recipedraft";
import { useMaalem } from "@/stores/maalem";

/** Writes a new recipe, or changes `recipe`. `done` closes the form of an existing one. */
const props = defineProps<{ recipe?: Recipe }>();
const emit = defineEmits<{ done: [] }>();
const { t, locale } = useI18n();
const store = useMaalem();
const draft = ref(draftOf(props.recipe));
watch(() => props.recipe?.id, () => (draft.value = draftOf(props.recipe)));

const made = computed(() => recipeOfDraft(draft.value));
const problem = computed(() => {
  const r = made.value;
  if (!r.trigger) return "";
  if (r.trigger.kind === "schedule" && !TRIGGER_TIME.test(r.trigger.time)) return t("workspaceView.triggerBadTime");
  if (r.trigger.kind === "issue" && !r.trigger.label) return t("workspaceView.triggerNoLabel");
  return triggerProblem(r, r.trigger) ? t("workspaceView.triggerRefused", { placeholder: PLACEHOLDER }) : "";
});
const ok = computed(() => !!made.value.name && !!(made.value.agent || made.value.model || made.value.mode || made.value.prompt || made.value.taskTitle) && !problem.value);

const triggers = computed(() => [
  { value: "", label: t("workspaceView.triggerNone") },
  { value: "schedule", label: t("workspaceView.triggerSchedule") },
  { value: "issue", label: t("workspaceView.triggerIssue") },
]);
// 4 January 2026 is a Sunday: day 0
const days = computed(() => [{ value: "", label: t("workspaceView.triggerDaily") }, ...[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: new Date(2026, 0, 4 + d).toLocaleDateString(locale.value, { weekday: "long" }) }))]);

function save() {
  if (!ok.value) return;
  if (props.recipe) store.updateRecipe(props.recipe.id, made.value);
  else store.addRecipe(made.value);
  draft.value = draftOf();
  emit("done");
}
</script>

<template>
  <form class="grid gap-2 text-sm" @submit.prevent="save">
    <div class="flex flex-wrap gap-2">
      <Input v-model="draft.name" :placeholder="t('workspaceView.recipeName')" class="h-8 w-56" />
      <Input v-model="draft.description" :placeholder="t('workspaceView.recipeDescription')" class="h-8 min-w-48 flex-1" />
    </div>
    <div class="flex flex-wrap gap-2">
      <AgentSelect v-model="draft.agent" :agents="store.agents" :empty="t('workspaceView.defaultAgent')" class="w-44" />
      <Input v-model="draft.model" :placeholder="t('workspaceView.recipeModel')" class="h-8 w-40 text-xs" />
      <Input v-model="draft.mode" list="recipe-modes" :placeholder="t('workspaceView.recipeModeField')" class="h-8 w-40 text-xs" />
      <datalist id="recipe-modes"><option value="plan" /><option value="acceptEdits" /><option value="default" /></datalist>
      <Input v-model="draft.taskTitle" :placeholder="t('workspaceView.recipeTaskField')" class="h-8 min-w-48 flex-1 text-xs" />
    </div>
    <textarea v-model="draft.prompt" rows="2" class="rounded-md border bg-background px-3 py-2 text-xs" :placeholder="t('workspaceView.recipePrompt', { placeholder: PLACEHOLDER })" />
    <div class="flex flex-wrap items-center gap-2">
      <SelectMenu v-model="draft.trigger" :options="triggers" :label="t('workspaceView.trigger')" class="w-48" />
      <template v-if="draft.trigger === 'schedule'">
        <SelectMenu v-model="draft.day" :options="days" :label="t('workspaceView.triggerDay')" class="w-40" />
        <Input v-model="draft.time" type="time" :aria-label="t('workspaceView.triggerTime')" class="h-8 w-28 text-xs" />
      </template>
      <Input v-else-if="draft.trigger === 'issue'" v-model="draft.label" :placeholder="t('workspaceView.triggerLabel')" class="h-8 w-48 text-xs" />
    </div>
    <p v-if="draft.trigger" class="text-xs text-muted-foreground">{{ draft.trigger === "issue" ? t("workspaceView.triggerIssueHelp") : t("workspaceView.triggerScheduleHelp") }}</p>
    <p v-if="problem" role="alert" class="text-xs text-amber-300">{{ problem }}</p>
    <div class="flex gap-2">
      <Button size="sm" type="submit" :disabled="!ok"><Plus v-if="!recipe" class="size-4" /> {{ recipe ? t("workspaceView.saveRecipe") : t("workspaceView.addRecipe") }}</Button>
      <Button v-if="recipe" size="sm" type="button" variant="ghost" @click="emit('done')">{{ t("common.cancel") }}</Button>
    </div>
  </form>
</template>
