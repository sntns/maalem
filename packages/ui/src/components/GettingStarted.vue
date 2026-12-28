<script setup lang="ts">
import { BookOpen, Check, Circle, Eye, FolderTree, GitCompareArrows, Keyboard, MessagesSquare, ShieldQuestion } from "@lucide/vue";
import { computed, ref } from "vue";
import { Button } from "@/components/ui/button";
import { askNewSession } from "@/lib/newsession";
import { dismissOnceCreated, hasTestedAgent, nextStep, stepsOf, wizardOpen } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";
import PageSection from "./PageSection.vue";

/** The first-steps checklist (what is done, what is next) and the few ideas that make Maalem make sense. Used at the end of the wizard and as the help page. */
const props = defineProps<{ embedded?: boolean }>();
const emit = defineEmits<{ done: [] }>();
const store = useMaalem();
const { t } = useI18n();
const progress = computed(() => ({ agentTested: hasTestedAgent.value, workspace: store.workspaces.length > 0, repo: store.wsRepos.length > 0, session: store.wsSessions.length > 0 }));
const steps = computed(() => stepsOf(progress.value));
const next = computed(() => nextStep(progress.value));
const creating = ref(false);
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? "⌘" : "Ctrl+";

const TIPS = computed(() => [
  { icon: GitCompareArrows, title: t("gettingStarted.tipWorktreeTitle"), text: t("gettingStarted.tipWorktree") },
  { icon: MessagesSquare, title: t("gettingStarted.tipViewsTitle"), text: t("gettingStarted.tipViews") },
  { icon: ShieldQuestion, title: t("gettingStarted.tipControlTitle"), text: t("gettingStarted.tipControl") },
  { icon: Eye, title: t("gettingStarted.tipReviewTitle"), text: t("gettingStarted.tipReview") },
  { icon: FolderTree, title: t("gettingStarted.tipSearchTitle"), text: t("gettingStarted.tipSearch") },
  { icon: Keyboard, title: t("gettingStarted.tipShortcutsTitle"), text: t("gettingStarted.tipShortcuts", { mod }) },
]);
/** The new session is written in its own view; the wizard is done once it is really started, not now. */
function startSession() {
  if (props.embedded) dismissOnceCreated(() => store.createdId);
  askNewSession();
}
const finish = () => {
  wizardOpen.value = false;
  store.view = { kind: "session" };
  emit("done");
};
</script>

<template>
  <div :class="cn('w-full', props.embedded && 'mx-auto max-w-2xl')">
    <header v-if="props.embedded" class="flex items-center gap-2">
      <BookOpen class="size-5 text-muted-foreground" />
      <h2 class="text-xl font-semibold">{{ t("gettingStarted.title") }}</h2>
    </header>

    <PageSection :title="t('gettingStarted.steps')" :hint="creating && !store.workspace ? t('gettingStarted.createWorkspaceFirst') : undefined">
      <template v-if="!props.embedded && store.isAdmin && store.withHistory.length" #action><Button size="sm" variant="outline" @click="store.view = { kind: 'history' }">{{ t("recover.link") }}</Button></template>
      <div v-for="s in steps" :key="s.id" class="flex min-h-11 items-center gap-3 px-4 py-1.5 text-[0.84375rem]">
        <Check v-if="s.done" class="size-4 shrink-0 text-emerald-400" :aria-label="t('gettingStarted.done')" />
        <Circle v-else class="size-4 shrink-0 text-muted-foreground" :aria-label="t('gettingStarted.todo')" />
        <span :class="cn('min-w-0 flex-1', s.done && 'text-muted-foreground')">{{ s.label }}</span>
        <Button v-if="next?.id === s.id && s.id === 'session'" size="sm" @click="store.workspace ? startSession() : (creating = !creating)">{{ t("gettingStarted.createSession") }}</Button>
        <Button v-else-if="next?.id === s.id && !props.embedded && store.isAdmin" size="sm" variant="outline" @click="wizardOpen = true">{{ t("gettingStarted.continue") }}</Button>
      </div>
    </PageSection>

    <PageSection :title="t('gettingStarted.know')">
      <article v-for="tip in TIPS" :key="tip.title" class="flex gap-3 px-4 py-3">
        <component :is="tip.icon" class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div class="min-w-0"><h3 class="text-[0.84375rem]">{{ tip.title }}</h3><p class="mt-0.5 text-[0.78125rem] leading-normal text-muted-foreground">{{ tip.text }}</p></div>
      </article>
    </PageSection>

    <footer v-if="props.embedded" class="mt-6 flex justify-end">
      <Button @click="finish">{{ t("gettingStarted.finish") }}</Button>
    </footer>
  </div>
</template>
