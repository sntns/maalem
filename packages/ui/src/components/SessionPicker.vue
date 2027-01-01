<script setup lang="ts">
import { ChevronRight, Copy, Ellipsis, ExternalLink, FolderGit2, LoaderCircle, Play, Plus, Trash2 } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import AttentionList from "./AttentionList.vue";
import AgentIcon from "./AgentIcon.vue";
import SessionLines from "./SessionLines.vue";
import { copyText, openMenu } from "@/lib/contextmenu";
import { askNewSession } from "@/lib/newsession";
import { outsideSessions, repoFor } from "@/lib/history";
import { keptOpen } from "@/lib/layout";
import { ago } from "@/lib/sessionmeta";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

/** A phone's list of sessions: those of the workspace, as in a desktop's left column, then what runs outside Maalem, then what waits elsewhere. */
const store = useMaalem();
const { t } = useI18n();
// reviewer sessions (reviewOf) are reached from the diff; they stay out of the list unless asked
const showReviewers = ref(false);
const reviewerCount = computed(() => store.wsSessions.filter((s) => s.reviewOf).length);
// what an agent does outside Maalem in the folders of this workspace: opened to be followed, not moved
const outside = computed(() => outsideSessions(store.recentExternal, store.wsRepos));
// what was brought into Maalem and not gone on with yet: a folded group, it may be long
const MANY = 50;
const allKept = ref(false);
const keptShown = computed(() => (allKept.value ? store.wsKept : store.wsKept.slice(0, MANY)));
const agentName = (id: string) => store.agents.find((a) => a.id === id)?.label ?? id;
type Outside = { id: string; agent: string; title: string; cwd: string; at?: string };
const isShown = (s: Outside) => store.view.kind === "external" && store.view.id === s.id && store.view.agent === s.agent;
const where = (s: Outside & { repoId?: string }) => store.repos.find((r) => r.id === (s.repoId ?? repoFor(s.cwd, store.wsRepos)))?.name ?? s.cwd.split("/").pop();
function keptMenu(e: MouseEvent, s: Outside) {
  openMenu(e, [
    { label: t("sessionPicker.open"), icon: ExternalLink, action: () => follow(s) },
    { label: t("recover.resume"), icon: Play, action: () => follow(s, true) },
    { separator: true },
    { label: t("sessionPicker.copyTitle"), icon: Copy, action: () => copyText(s.title) },
    { label: t("recover.forget"), icon: Trash2, danger: true, action: () => confirm(t("recover.confirmForget", { title: s.title })) && store.forgetKept(s.agent, [s.id]) },
  ]);
}
// the list stays on screen: read again from time to time, when it comes back in view, and when a session was made (it may be one of them)
const refresh = () => !document.hidden && store.connected && store.loadRecent();
let timer: ReturnType<typeof setInterval>;
onMounted(() => { store.loadRecent(); timer = setInterval(refresh, 20_000); });
onBeforeUnmount(() => clearInterval(timer));
watch([() => store.connected, () => store.wsSessions.length, () => store.withHistory.length], refresh);
function follow(s: Outside, resume = false) {
  store.showExternal(s.agent, s.id, resume);
}
function recoverPage() {
  store.view = { kind: "history" };
}
function showFolders() {
  store.showExternal(store.historyAgent);
}
</script>

<template>
  <div class="flex min-h-0 flex-col">
    <div class="flex items-center gap-2 pb-0.5 pl-4 pr-2 pt-2">
      <h2 id="phone-sessions" class="text-xs text-muted-foreground">{{ t("sessionPicker.sessions") }}</h2>
      <button v-if="reviewerCount" type="button" :class="cn('rounded px-1.5 py-1 text-xs text-muted-foreground', showReviewers && 'bg-accent')" :aria-pressed="showReviewers" :title="showReviewers ? t('sessionPicker.hideReviewers') : t('sessionPicker.showReviewers')" @click="showReviewers = !showReviewers">{{ t("sessionPicker.reviewers", { count: reviewerCount }, reviewerCount) }}</button>
      <button type="button" class="ml-auto flex min-h-9 items-center gap-1 rounded-md px-2 text-[0.8125rem] active:bg-accent" @click="askNewSession()"><Plus class="size-4" /> {{ t("sessionPicker.newSession") }}</button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto pb-3">
      <p v-if="store.creating" role="status" class="flex items-center gap-2 px-4 py-2 text-[0.8125rem] text-muted-foreground"><LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" /> {{ t("sessionPicker.starting") }}</p>
      <SessionLines phone labelledby="phone-sessions" :reviewers="showReviewers" @pick="store.select" />
      <template v-if="store.isAdmin && store.workspace">
        <button v-if="store.wsRepos.length" type="button" class="flex w-full items-center mt-2 gap-2 border-t px-4 py-2.5 text-left text-[0.8125rem] hover:bg-accent/50" @click="showFolders"><FolderGit2 class="size-4 shrink-0 text-muted-foreground" /> {{ t("folders.menu", { count: store.wsRepos.length }, store.wsRepos.length) }}</button>
        <button v-if="store.wsKept.length" type="button" class="flex w-full items-center gap-1.5 pb-1 pl-4 pt-3 text-left text-xs text-muted-foreground hover:text-foreground" :aria-expanded="keptOpen" @click="keptOpen = !keptOpen"><ChevronRight :class="cn('size-3 shrink-0 transition-transform', keptOpen && 'rotate-90')" /> {{ t("recover.group") }} <span class="tabular-nums">{{ store.wsKept.length }}</span></button>
        <template v-if="keptOpen">
          <div v-for="s in keptShown" :key="`${s.agent}/${s.id}`" :class="cn('group relative hover:bg-accent/50', isShown(s) && 'bg-accent hover:bg-accent')" @contextmenu="keptMenu($event, s)">
            <button type="button" class="flex w-full items-start gap-1.5 py-1.5 pl-4 pr-10 text-left" @click="follow(s)">
              <AgentIcon :agent="s.agent" class="mt-[3px] size-3.5 shrink-0" />
              <span class="min-w-0 flex-1"><span class="block truncate text-[0.8125rem]">{{ s.title }}</span><span class="block truncate text-[0.6875rem] text-muted-foreground" :title="s.at ?? s.cwd">{{ ago(s.updatedAt) || t("sessionPicker.justNow") }} · {{ where(s) }}</span></span>
            </button>
            <button type="button" class="absolute right-2 top-2 grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" :title="t('sessionPicker.actions')" :aria-label="t('sessionPicker.actionsFor', { title: s.title })" @click="keptMenu($event, s)"><Ellipsis class="size-4" /></button>
          </div>
          <button v-if="store.wsKept.length > MANY && !allKept" type="button" class="w-full py-1.5 pl-4 text-left text-xs text-muted-foreground underline" @click="allKept = true">{{ t("recover.showAll", { count: store.wsKept.length }) }}</button>
        </template>
        <div v-if="outside.length" class="pb-1 pl-4 pt-3 text-xs text-muted-foreground">{{ t("recover.outside") }}</div>
        <div v-for="s in outside" :key="`${s.agent}/${s.id}`" :class="cn('group relative hover:bg-accent/50', isShown(s) && 'bg-accent hover:bg-accent')">
          <button type="button" class="flex w-full items-start gap-1.5 py-1.5 pl-4 pr-3 text-left" :title="t('recover.followIn', { agent: agentName(s.agent) })" @click="follow(s)">
            <AgentIcon :agent="s.agent" class="mt-[3px] size-3.5 shrink-0" />
            <span class="min-w-0 flex-1"><span class="block truncate pr-16 text-[0.8125rem]">{{ s.title }}</span><span class="block truncate text-[0.6875rem] text-muted-foreground" :title="s.at ?? s.cwd">{{ ago(s.updatedAt) || t("sessionPicker.justNow") }} · {{ where(s) }}{{ s.worktree ? ` · ${t("explorer.worktree", 1)}` : "" }}</span></span>
          </button>
          <button v-if="s.maalemSession" type="button" class="absolute right-2 top-1.5 rounded px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground hover:bg-accent hover:text-foreground" :title="t('folders.importedTitle')" @click="store.select(s.maalemSession)">{{ t("folders.imported") }}</button>
          <button v-else type="button" class="absolute right-2 top-1.5 rounded border bg-background px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground hover:bg-accent hover:text-foreground" :title="t('folders.importTitle')" :aria-label="t('folders.importNamed', { title: s.title })" @click="follow(s, true)">{{ t("recover.resumeGo") }}</button>
        </div>
        <button v-if="store.withHistory.length" type="button" class="w-full py-2 pl-4 pr-3 text-left text-xs text-muted-foreground underline hover:text-foreground" @click="recoverPage">{{ t("recover.link") }}</button>
      </template>
    </div>
    <AttentionList class="max-h-[40%] shrink-0 border-t px-1.5 pb-1" />
  </div>
</template>
