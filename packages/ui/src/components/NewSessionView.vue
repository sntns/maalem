<script setup lang="ts">
import { FolderGit2, LoaderCircle, MessageSquarePlus, Swords, X } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { CORE_SETTINGS, DEFAULT_AGENT, canUseMode, recipeAsksInput, type AttachmentUpload } from "@maalem/protocol";
import AgentSelect from "./AgentSelect.vue";
import Composer from "./Composer.vue";
import SelectMenu from "./SelectMenu.vue";
import SessionOptions from "./SessionOptions.vue";
import { clearPending } from "@/lib/attachments";
import { newSessionDraftKey, putDraft, takeDraft } from "@/lib/composerdraft";
import { draftOptions, optionsToSend, type OptionValue } from "@/lib/draftoptions";
import { draftTask, drafts, knownOptions } from "@/lib/newsession";
import { withPending } from "@/lib/sessionmeta";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * A session not started yet, where the transcript goes (as in Claude Code): an empty state, what the session will work on (repositories,
 * task, agent, recipe, race) in one compact row, and the composer with the usual pills. Sending the first message starts it: no empty
 * session is made for a "new session" that is left. The daemon still decides everything (`planStart`).
 */
const { t } = useI18n();
const store = useMaalem();
const chosen = ref<string[]>([]);
const taskId = draftTask;
const prompt = computed({ get: () => drafts[taskId.value] ?? "", set: (v: string) => (drafts[taskId.value] = v) }); // cleared once the session exists
// which agent runs the session: only asked when an extension offers more than one
const agent = ref("");
const usable = computed(() => store.agents.filter((a) => a.available));
const preferred = (list: { id: string }[]) => list.find((a) => a.id === store.setting<string>("sessions.defaultAgent"))?.id ?? list.find((a) => a.id === DEFAULT_AGENT)?.id ?? list[0]?.id ?? "";
// follow the default (user or workspace setting), unless the person picked another one that is still usable
watch(usable, (list) => { if (!list.some((a) => a.id === agent.value)) agent.value = preferred(list); }, { immediate: true });
watch(() => store.setting<string>("sessions.defaultAgent"), () => { agent.value = preferred(usable.value); });

/** Those a session can be started on: the others have no folder on the machine any more. */
const usableRepos = computed(() => store.wsRepos.filter((r) => !r.missing));
const task = computed(() => store.taskOf(taskId.value || undefined));
const openTasks = computed(() => store.wsTasks.filter((x) => x.status === "open"));
// Picking a task preselects its repository scope.
watch(
  [usableRepos, taskId],
  () => {
    const known = new Set(usableRepos.value.map((r) => r.id));
    chosen.value = chosen.value.filter((id) => known.has(id));
    if (!chosen.value.length) chosen.value = (task.value?.repoIds?.length ? task.value.repoIds : usableRepos.value.map((r) => r.id)).filter((id) => known.has(id));
  },
  { immediate: true, deep: true },
);
watch([taskId, () => task.value?.repoIds.join()], () => {
  if (task.value?.repoIds.length) chosen.value = task.value.repoIds.filter((id) => usableRepos.value.some((r) => r.id === id));
});
// `@` in the composer: the chosen repositories' checkouts, read when first asked; named as the session's worktrees will be (a repository's
// own folder first when there are several)
const mentionFiles = computed(() => {
  const lists = chosen.value.map((id) => ({ name: store.wsRepos.find((r) => r.id === id)?.name ?? id, files: store.repoFiles[id]?.files }));
  if (lists.every((l) => !l.files)) return undefined;
  return lists.flatMap((l) => (l.files ?? []).map((f) => (lists.length > 1 ? `${l.name}/${f}` : f)));
});
function loadMentionFiles() {
  for (const id of chosen.value) if (!store.repoFiles[id]) store.refreshRepo(id);
}
function toggle(id: string) {
  chosen.value = chosen.value.includes(id) ? chosen.value.filter((x) => x !== id) : [...chosen.value, id];
}

// a recipe of the workspace: its agent, model, mode, prompt and task apply; the first message replaces its prompt
const recipeId = ref("");
const recipe = computed(() => store.wsRecipes.find((r) => r.id === recipeId.value));
const input = ref("");
watch(() => store.wsRecipes.map((r) => r.id).join(), () => { if (recipeId.value && !recipe.value) recipeId.value = ""; });
watch(recipe, (r) => { if (r?.agent && usable.value.some((a) => a.id === r.agent)) agent.value = r.agent; input.value = ""; });
const needsInput = computed(() => !!recipe.value && recipeAsksInput(recipe.value));
// a race: the same prompt on several sessions (agents or models), compared side by side afterwards
const race = ref(false);
const racers = ref<{ agent: string; model: string }[]>([]);
watch(race, (on) => { if (on && racers.value.length < 2) racers.value = [{ agent: agent.value, model: "" }, { agent: agent.value, model: "" }]; });

// model, effort, switches and permission mode, before the agent runs (lib/draftoptions.ts)
const modeSetting = CORE_SETTINGS.find((s) => s.key === "sessions.defaultMode");
const MODES = (modeSetting?.type === "enum" ? modeSetting.options : []).map((o) => ({ value: String(o.value), label: o.label }));
const picked = ref<Record<string, OptionValue>>({});
watch(agent, () => (picked.value = {}));
const base = computed(() => draftOptions(knownOptions.value[agent.value], MODES, store.setting<string>("sessions.defaultMode") ?? "default"));
const shown = computed(() => withPending(base.value, picked.value));
const pick = (id: string, value: OptionValue) => (picked.value = { ...picked.value, [id]: value });
/** Maj+Tab in the composer: next permission mode, as in a running session. */
function cycleMode() {
  const m = shown.value.find((o) => o.id === "mode");
  const items = (m?.options ?? []).filter((c) => canUseMode(c.value, store.isAdmin));
  if (!m || !items.length) return;
  const i = items.findIndex((c) => c.value === String(m.currentValue));
  pick("mode", items[(i + 1) % items.length]!.value);
}

const emptyOk = computed(() => !race.value && !!recipe.value?.prompt);
const canSend = computed(() => !store.creating && store.connected && chosen.value.length > 0 && (!needsInput.value || input.value.trim() !== "") && (!race.value || (racers.value.length >= 2 && racers.value.every((r) => r.agent))));
const placeholder = computed(() => (race.value ? t("newSession.promptRace") : recipe.value?.prompt ? t("newSession.promptRecipe") : t("newSession.promptInitial")));

/** The draft goes once its session exists, unless it was changed meanwhile. */
async function send(text: string, attachments: AttachmentUpload[] = []) {
  if (!canSend.value || (!text && !emptyOk.value && !attachments.length)) return;
  const key = taskId.value;
  const sent = drafts[key];
  // The stored draft goes now: once the session exists this view (and its composer) is gone before `send` resumes, and a reload or the
  // next new session must not bring back what was sent. It comes back if the session could not be made.
  const taken = takeDraft(newSessionDraftKey(key));
  const options = optionsToSend(base.value, picked.value);
  const common = { repoIds: chosen.value, taskId: taskId.value || undefined, prompt: text, attachments, recipeId: recipeId.value, input: input.value, options };
  const id = race.value
    ? await store.createSession({ ...common, racers: racers.value.map((r) => ({ agent: r.agent, ...(r.model.trim() ? { model: r.model.trim() } : {}) })) })
    : await store.createSession({ ...common, agent: recipe.value?.agent ? undefined : agent.value || undefined });
  if (!id) return putDraft(newSessionDraftKey(key), taken); // the error is shown apart; what was written stays
  if (drafts[key] === sent) delete drafts[key];
  else if (drafts[key]) putDraft(newSessionDraftKey(key), { text: drafts[key]!, pastes: taken.pastes }); // written meanwhile: kept
  clearPending(newSessionDraftKey(key)); // they went with the first message
  input.value = "";
  race.value = false;
  picked.value = {};
}
const chip = (on: boolean) => cn("inline-flex h-7 max-w-48 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs", on ? "border-primary/50 bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-accent");
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="grid min-h-0 flex-1 place-items-center overflow-y-auto px-4 py-3">
      <div class="grid max-w-md justify-items-center gap-2 text-center">
        <MessageSquarePlus class="size-6 text-muted-foreground" />
        <h2 class="text-base font-semibold">{{ t("newSession.newSession") }}</h2>
        <p v-if="store.creating" role="status" class="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" /> {{ t("sessionPicker.starting") }}</p>
        <template v-else>
          <p class="text-sm text-muted-foreground">{{ race ? t("newSession.startRace", { count: racers.length }) : t("newSession.hint") }}</p>
          <button v-if="store.wsRepos.length" type="button" class="text-[0.8125rem] text-muted-foreground underline underline-offset-2 hover:text-foreground" @click="store.view = { kind: 'repos' }">{{ t("newSession.readCode") }}</button>
          <p v-if="task" class="text-xs text-muted-foreground">{{ t("newSession.hintFor", { task: task.title }) }}</p>
        </template>
        <p v-if="recipe && (recipe.description || recipe.prompt)" class="rounded border bg-muted/30 px-2 py-1 text-[0.6875rem] text-muted-foreground">{{ recipe.description }}<template v-if="recipe.prompt"> « {{ recipe.prompt }} »</template></p>
      </div>
    </div>

    <div class="mx-auto grid w-full max-w-3xl gap-2 px-3 pb-1.5">
      <p v-if="!store.wsRepos.length" class="text-xs text-muted-foreground">
        {{ t("newSession.noRepos") }}
        <button type="button" class="underline" @click="store.showWorkspace('repos')">{{ t("newSession.addRepo") }}</button>
      </p>
      <MissingRepos />
      <div class="flex flex-wrap items-center gap-1">
        <div v-if="store.wsRepos.length" role="group" :aria-label="t('newSession.sessionRepos')" class="contents">
          <button v-for="r in usableRepos" :key="r.id" type="button" :class="chip(chosen.includes(r.id))" :aria-pressed="chosen.includes(r.id)" :title="task?.repoIds.includes(r.id) ? `${r.name} ${t('newSession.fromTask')}` : r.name" @click="toggle(r.id)">
            <FolderGit2 class="size-3.5 shrink-0" /><span class="truncate font-mono">{{ r.name }}</span>
          </button>
        </div>
        <SelectMenu v-if="openTasks.length || taskId" v-model="taskId" class="h-7 max-w-48" :label="t('taskView.newSessionTitle')" :options="[{ value: '', label: t('newSession.noTask') }, ...openTasks.map((x) => ({ value: x.id, label: x.title }))]" />
        <AgentSelect v-if="!race && store.agents.length > 1" v-model="agent" :agents="store.agents" :title="t('newSession.agent')" class="w-40" />
        <SelectMenu v-if="store.wsRecipes.length" v-model="recipeId" class="h-7 max-w-48" :label="recipe?.description || t('newSession.recipe')" :options="[{ value: '', label: t('newSession.noRecipe') }, ...store.wsRecipes.map((r) => ({ value: r.id, label: r.name }))]" />
        <button type="button" :class="chip(race)" :aria-pressed="race" :title="t('newSession.race')" @click="race = !race"><Swords class="size-3.5" /> {{ t("newSession.raceShort") }}</button>
      </div>
      <p v-if="usableRepos.length && !chosen.length" class="text-xs text-amber-500">{{ t("newSession.noRepoChosen") }}</p>
      <input v-if="needsInput" v-model="input" class="h-8 rounded-md border bg-background px-2 text-xs" :placeholder="t('newSession.askInput')" />
      <div v-if="race" class="grid gap-1">
        <div v-for="(r, i) in racers" :key="i" class="flex items-center gap-1">
          <AgentSelect v-model="r.agent" :agents="usable" class="flex-1" />
          <input v-model="r.model" class="h-8 w-28 rounded-md border bg-background px-2 text-xs" :placeholder="t('newSession.modelPlaceholder')" :title="t('newSession.modelTitle')" />
          <button v-if="racers.length > 2" type="button" class="text-muted-foreground hover:text-foreground" :title="t('newSession.removeRacer')" :aria-label="t('newSession.removeRacer')" @click="racers.splice(i, 1)"><X class="size-3.5" /></button>
        </div>
        <button v-if="racers.length < 4" type="button" class="justify-self-start text-xs text-muted-foreground underline" @click="racers.push({ agent: agent, model: '' })">{{ t("newSession.addRacer") }}</button>
      </div>
    </div>

    <Composer v-model:text="prompt" draft :draft-key="taskId" :files="mentionFiles" :placeholder="placeholder" :can-send="canSend" :empty-ok="emptyOk" @send="send" @cycle-mode="cycleMode" @need-files="loadMentionFiles">
      <template #left><SessionOptions part="left" :options="shown" @set="pick" /></template>
      <template #right><SessionOptions part="right" :options="shown" @set="pick" /></template>
    </Composer>
  </div>
</template>
