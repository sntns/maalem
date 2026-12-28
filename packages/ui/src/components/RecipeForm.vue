<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { INPUT_PLACEHOLDER as PLACEHOLDER, triggerProblem, TRIGGER_TIME, type Recipe } from "@maalem/protocol";
import AgentSelect from "./AgentSelect.vue";
import PageField from "./PageField.vue";
import PageForm from "./PageForm.vue";
import SelectMenu from "./SelectMenu.vue";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { draftOf, recipeOfDraft } from "@/lib/recipedraft";
import { useMaalem } from "@/stores/maalem";

/** Writes a new recipe, or changes `recipe`; `done` closes it. */
const props = defineProps<{ recipe?: Recipe }>();
const emit = defineEmits<{ done: [] }>();
const { t, locale } = useI18n();
const store = useMaalem();
const draft = ref(draftOf(props.recipe));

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
const FIELD = "bg-background text-[0.8125rem] dark:bg-background";

function save() {
  if (!ok.value) return;
  if (props.recipe) store.updateRecipe(props.recipe.id, made.value);
  else store.addRecipe(made.value);
  emit("done");
}
</script>

<template>
  <PageForm :submit="recipe ? t('workspaceView.saveRecipe') : t('workspaceView.add')" :disabled="!ok" @submit="save" @cancel="emit('done')">
    <PageField :label="t('workspaceView.recipeName')"><Input v-model="draft.name" :placeholder="t('workspaceView.recipeNameExample')" :class="FIELD" /></PageField>
    <PageField :label="t('workspaceView.recipeDescription')"><Input v-model="draft.description" :class="FIELD" /></PageField>
    <PageField :label="t('workspaceView.recipePrompt')" wide :hint="t('workspaceView.recipesHelp', { placeholder: PLACEHOLDER })"><Textarea v-model="draft.prompt" rows="3" :class="FIELD" :placeholder="t('workspaceView.recipePromptExample', { placeholder: PLACEHOLDER })" /></PageField>
    <PageField :label="t('newSession.agent')"><AgentSelect v-model="draft.agent" :agents="store.agents" :empty="t('workspaceView.defaultAgent')" class="[&>button]:rounded-lg [&>button]:text-[0.8125rem]" /></PageField>
    <PageField :label="t('workspaceView.recipeModel')"><Input v-model="draft.model" :placeholder="t('workspaceView.agentsOwn')" :class="FIELD" /></PageField>
    <PageField :label="t('workspaceView.recipeModeField')"><Input v-model="draft.mode" list="recipe-modes" :placeholder="t('workspaceView.workspacesOwn')" :class="FIELD" /><datalist id="recipe-modes"><option value="plan" /><option value="acceptEdits" /><option value="default" /></datalist></PageField>
    <PageField :label="t('workspaceView.recipeTaskField')"><Input v-model="draft.taskTitle" :placeholder="t('page.none')" :class="FIELD" /></PageField>
    <PageField :label="t('workspaceView.trigger')"><SelectMenu v-model="draft.trigger" :options="triggers" :label="t('workspaceView.trigger')" class="w-full" /></PageField>
    <PageField v-if="draft.trigger === 'issue'" :label="t('workspaceView.triggerLabel')"><Input v-model="draft.label" placeholder="agent" :class="FIELD" /></PageField>
    <div v-else-if="draft.trigger === 'schedule'" class="grid grid-cols-[1fr_7rem] gap-3">
      <PageField :label="t('workspaceView.triggerDay')"><SelectMenu v-model="draft.day" :options="days" :label="t('workspaceView.triggerDay')" class="w-full" /></PageField>
      <PageField :label="t('workspaceView.triggerTime')"><Input v-model="draft.time" type="time" :class="FIELD" /></PageField>
    </div>
    <p v-if="draft.trigger" class="text-xs text-muted-foreground md:col-span-2">{{ draft.trigger === "issue" ? t("workspaceView.triggerIssueHelp") : t("workspaceView.triggerScheduleHelp") }}</p>
    <template v-if="problem" #note><span role="alert" class="text-amber-300">{{ problem }}</span></template>
  </PageForm>
</template>
