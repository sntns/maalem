<script setup lang="ts">
import { computed, provide, ref } from "vue";
import { useI18n } from "vue-i18n";
import AgentsPanel from "./AgentsPanel.vue";
import MessagesPanel from "./MessagesPanel.vue";
import PageShell from "./PageShell.vue";
import TabRow, { type RowTab } from "./TabRow.vue";
import TaskList from "./TaskList.vue";
import TaskView from "./TaskView.vue";
import WorkspaceCi from "./WorkspaceCi.vue";
import WorkspaceRepos from "./WorkspaceRepos.vue";
import { Button } from "@/components/ui/button";
import { activityItems, type ActivityItem } from "@/extensions/host";
import { activate, hiddenItems, hideItem, isActive, moveItem, overviewMore, overviewTabs, showItem } from "@/lib/activity";
import { atWork, railSessions } from "@/lib/attention";
import { redRuns } from "@/lib/ci";
import { openMenu } from "@/lib/contextmenu";
import type { TabState } from "@/lib/sessionviews";
import { useMaalem } from "@/stores/maalem";

/**
 * The workspace as a whole, on a desktop: what its agents do and what waits on the person first, then the pages that are not one session's
 * (the CI, the repositories' code, Git, the pull requests, the messages between sessions, the tasks) as its other tabs. `item`: the extension's page shown, if it is one.
 */
const props = defineProps<{ item?: ActivityItem }>();
provide("overview", true);
const store = useMaalem();
const { t } = useI18n();
const sessions = computed(() => railSessions(store.wsSessions));
const working = computed(() => sessions.value.filter(atWork).length);
const addingTask = ref(false);

/** What waits behind a tab: messages to let through, a contract to decide on its task's page, or the number an extension gives. */
function stateOf(key: string): TabState | undefined {
  const red = key === "ci" ? redRuns(store.ciRepos ?? []) : 0;
  if (red) return { text: t("ci.red", { count: red }, red), tone: "bad" };
  const waiting = store.pendingHandoffs.filter((h) => (key === "messages" ? h.kind === "message" : key === "tasks" && !!h.taskId && h.kind !== "message")).length;
  if (waiting) return { text: t(key === "messages" ? "overview.toApprove" : "overview.toDecide", { count: waiting }, waiting), tone: "wait" };
  const n = activityItems.value.find((i) => i.key === key)?.badge?.();
  return n ? { text: String(n), tone: "quiet" } : undefined;
}
/** The room a tab keeps for its state, so that the row does not move when one appears. */
const longest: Record<string, () => string> = { ci: () => t("ci.red", { count: 88 }, 88), messages: () => t("overview.toApprove", { count: 88 }, 88), tasks: () => t("overview.toDecide", { count: 88 }, 88) };
const asTab = ({ key, label }: { key: string; label: string }): RowTab => {
  const state = stateOf(key);
  return { key, label, fixed: key === "overview", ...(state ? { state } : {}), ...(longest[key] ? { longest: [longest[key]()] } : activityItems.value.find((i) => i.key === key)?.badge ? { longest: ["888"] } : {}) };
};
const tabs = computed(() => overviewTabs.value.map(asTab));
const more = computed(() => overviewMore.value.map(asTab));
const active = computed(() => [...tabs.value, ...more.value].find((x) => isActive(x.key))?.key);
function tabMenu(e: MouseEvent, key: string) {
  const tab = tabs.value.find((x) => x.key === key);
  openMenu(e, [!!tab && !tab.fixed && { label: t("activityBar.hide", { label: tab.label }), action: () => hideItem(key) }, ...hiddenItems.value.map((h) => ({ label: t("activityBar.show", { label: h.label }), action: () => showItem(h.key) }))]);
}
const view = computed(() => props.item?.view ?? props.item?.panel);
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="window-bar flex min-h-12 min-w-0 shrink-0 items-center gap-3 overflow-hidden px-5 pt-1.5">
      <h1 class="shrink-0 text-sm font-semibold">{{ t("overview.title") }}</h1>
      <span class="min-w-0 truncate text-[0.8125rem] text-muted-foreground">{{ t("overview.sessions", { count: sessions.length }, sessions.length) }}<template v-if="working">, {{ t("overview.working", { count: working }) }}</template></span>
    </header>
    <TabRow movable :tabs="tabs" :more="more" :active="active" :label="t('overview.title')" @pick="activate" @menu="tabMenu" @move="moveItem" />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <component :is="view" v-if="item && view" :key="item.key" :api="item.api" />
      <WorkspaceCi v-else-if="store.view.kind === 'ci'" />
      <WorkspaceRepos v-else-if="store.view.kind === 'repos'" />
      <PageShell v-else-if="store.view.kind === 'messages'" fill><MessagesPanel /></PageShell>
      <PageShell v-else-if="store.view.kind === 'tasks'">
        <TaskList v-model:adding="addingTask" class="[&>section:first-child]:mt-0">
          <template #action><Button size="sm" variant="outline" @click="addingTask = !addingTask">{{ t("sessionSidebar.newTask") }}</Button></template>
        </TaskList>
      </PageShell>
      <TaskView v-else-if="store.view.kind === 'task'" />
      <AgentsPanel v-else />
    </div>
  </div>
</template>
