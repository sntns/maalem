<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import AgentHistory from "./AgentHistory.vue";
import AgentsPanel from "./AgentsPanel.vue";
import AuditView from "./AuditView.vue";
import ExternalSession from "./ExternalSession.vue";
import GettingStarted from "./GettingStarted.vue";
import MessagesPanel from "./MessagesPanel.vue";
import OverviewView from "./OverviewView.vue";
import PageShell from "./PageShell.vue";
import RaceView from "./RaceView.vue";
import SettingsView from "./SettingsView.vue";
import TaskList from "./TaskList.vue";
import TaskView from "./TaskView.vue";
import TeamView from "./TeamView.vue";
import UsageView from "./UsageView.vue";
import WorkspaceGate from "./WorkspaceGate.vue";
import WorkspaceCi from "./WorkspaceCi.vue";
import WorkspaceRepos from "./WorkspaceRepos.vue";
import WorkspaceView from "./WorkspaceView.vue";
import { Button } from "@/components/ui/button";
import { openItem } from "@/extensions/host";
import { inOverview } from "@/lib/activity";
import { gated } from "@/lib/gate";
import { isMobile } from "@/lib/mobile";
import { useMaalem } from "@/stores/maalem";

/** Every page that is not a session, for the desktop and the phone alike. A new page is added here, once. */
const store = useMaalem();
const { t } = useI18n();
const extItem = computed(() => (store.view.kind === "ext" ? openItem(store.view.key) : undefined));
const extView = computed(() => (extItem.value === "gone" ? undefined : extItem.value));
// the page of an extension that has no place in this workspace (no repository on its forge): back to the sessions
watch(extItem, (i) => i === "gone" && (store.view = { kind: "session" }), { immediate: true });
const addingTask = ref(false);
/** On a desktop the pages of the workspace are the tabs of its Overview; a phone has its bottom bar for them. */
const framed = computed(() => !isMobile.value && inOverview(store.view) && !gated(store));
</script>

<template>
  <OverviewView v-if="framed && (store.view.kind !== 'ext' || extView)" :item="extView" />
  <component :is="extView.view" v-else-if="extView?.view" :key="extView.key" :api="extView.api" />
  <!-- an extension's list (a phone shows it as one of its list pages) -->
  <PageShell v-else-if="extView?.panel" :title="extView.label"><component :is="extView.panel" :key="extView.key" :api="extView.api" /></PageShell>
  <!-- the settings stay reachable with no workspace -->
  <SettingsView v-else-if="store.view.kind === 'settings'" />
  <WorkspaceGate v-else-if="gated(store)" />
  <PageShell v-else-if="store.view.kind === 'help'" :title="t('gettingStarted.title')" :context="t('gettingStarted.context')"><GettingStarted /></PageShell>
  <AgentHistory v-else-if="store.view.kind === 'history'" />
  <ExternalSession v-else-if="store.view.kind === 'external'" :agent="store.view.agent" :id="store.view.id" :resume="store.view.resume" />
  <WorkspaceView v-else-if="store.view.kind === 'workspace'" />
  <PageShell v-else-if="store.view.kind === 'overview'" fill :title="t('overview.title')"><div class="-mx-4 min-h-0 flex-1 overflow-y-auto"><AgentsPanel /></div></PageShell>
  <WorkspaceCi v-else-if="store.view.kind === 'ci'" />
  <WorkspaceRepos v-else-if="store.view.kind === 'repos'" />
  <PageShell v-else-if="store.view.kind === 'messages'" fill :title="t('activity.messages')"><MessagesPanel /></PageShell>
  <PageShell v-else-if="store.view.kind === 'tasks'" :title="t('activity.tasks')">
    <template #actions><Button size="sm" variant="outline" @click="addingTask = !addingTask">{{ t("sessionSidebar.newTask") }}</Button></template>
    <TaskList v-model:adding="addingTask" />
  </PageShell>
  <TaskView v-else-if="store.view.kind === 'task'" />
  <UsageView v-else-if="store.view.kind === 'usage'" />
  <TeamView v-else-if="store.view.kind === 'team'" />
  <RaceView v-else-if="store.view.kind === 'race'" />
  <AuditView v-else-if="store.view.kind === 'audit'" />
</template>
