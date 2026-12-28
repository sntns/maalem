<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import PageShell from "./PageShell.vue";
import PageTabs from "./PageTabs.vue";
import TeamPanel from "./TeamPanel.vue";
import WorkspaceAutonomy from "./WorkspaceAutonomy.vue";
import WorkspaceChecks from "./WorkspaceChecks.vue";
import WorkspaceGeneral from "./WorkspaceGeneral.vue";
import WorkspaceSelect from "./WorkspaceSelect.vue";
import { isMobile } from "@/lib/mobile";
import { placeOf, WORKSPACE_TABS } from "@/lib/workspacepage";
import { useMaalem } from "@/stores/maalem";

/** The Workspace page: what holds for every session of the workspace, in four tabs (`lib/workspacepage.ts`). */
const { t } = useI18n();
const store = useMaalem();
const ws = computed(() => store.workspace);
const asked = computed(() => (store.view.kind === "workspace" ? store.view.section : undefined));
const at = computed(() => placeOf(asked.value));
const tab = computed({ get: () => at.value.tab, set: (key) => store.showWorkspace(key) });
const tabs = computed(() => WORKSPACE_TABS.map((key) => ({ key, label: t(`workspacePage.tabs.${key}`) })));
const open = computed(() => store.wsSessions.filter((s) => s.state !== "closed").length);
const context = computed(() => `${t("workspacePage.repos", { count: store.wsRepos.length }, store.wsRepos.length)}, ${t("workspacePage.openSessions", { count: open.value }, open.value)}`);

// a link to a section or to a setting (`showWorkspace("rules")`, a search of the settings) brings it into view
const body = ref<HTMLElement>();
const found = ref("");
watch(() => store.view, async () => {
  const place = at.value.place;
  found.value = place?.includes(".") ? place : "";
  await nextTick();
  if (!place) body.value?.closest("[data-page-scroll]")?.scrollTo({ top: 0 });
  else body.value?.querySelector(`[data-place="${CSS.escape(place)}"]`)?.scrollIntoView({ block: place.includes(".") ? "center" : "start" });
}, { immediate: true, flush: "post" });
</script>

<template>
  <PageShell v-if="ws" :title="ws.name" :context="context">
    <!-- a phone has no column to change workspace: the title does it -->
    <template v-if="isMobile" #title><div class="-ml-1 flex min-w-0 flex-1"><WorkspaceSelect /></div></template>
    <template #tabs><PageTabs v-model="tab" :tabs="tabs" :label="t('workspacePage.tabsLabel')" /></template>
    <div ref="body">
      <WorkspaceGeneral v-if="tab === 'general'" :key="ws.id" :found="found" />
      <WorkspaceAutonomy v-else-if="tab === 'autonomy'" :key="ws.id" :found="found" />
      <WorkspaceChecks v-else-if="tab === 'checks'" :key="ws.id" :found="found" />
      <TeamPanel v-else />
      <p v-if="!store.isAdmin && tab !== 'team'" class="mt-6 text-[0.78125rem] text-muted-foreground">{{ t("settingsView.adminOnly") }}</p>
    </div>
  </PageShell>
  <div v-else class="grid h-full place-items-center text-sm text-muted-foreground">{{ t("workspaceView.none") }}</div>
</template>
