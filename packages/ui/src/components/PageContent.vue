<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AgentHistory from "./AgentHistory.vue";
import AuditView from "./AuditView.vue";
import ExternalSession from "./ExternalSession.vue";
import GettingStarted from "./GettingStarted.vue";
import PageShell from "./PageShell.vue";
import RaceView from "./RaceView.vue";
import SettingsView from "./SettingsView.vue";
import TaskView from "./TaskView.vue";
import TeamView from "./TeamView.vue";
import UsageView from "./UsageView.vue";
import WorkspaceGate from "./WorkspaceGate.vue";
import WorkspaceView from "./WorkspaceView.vue";
import { activityItems } from "@/extensions/host";
import { gated } from "@/lib/gate";
import { useMaalem } from "@/stores/maalem";

/** Every page that is not a session, for the desktop and the phone alike. A new page is added here, once. */
const store = useMaalem();
const { t } = useI18n();
const extView = computed(() => (store.view.kind === "ext" ? activityItems.value.find((i) => i.key === (store.view as { key: string }).key && i.view) : undefined));
</script>

<template>
  <component :is="extView.view" v-if="extView" :key="extView.key" :api="extView.api" />
  <!-- the settings stay reachable with no workspace -->
  <SettingsView v-else-if="store.view.kind === 'settings'" />
  <WorkspaceGate v-else-if="gated(store)" />
  <PageShell v-else-if="store.view.kind === 'help'" :title="t('gettingStarted.title')"><GettingStarted /></PageShell>
  <AgentHistory v-else-if="store.view.kind === 'history'" class="h-full overflow-y-auto" />
  <ExternalSession v-else-if="store.view.kind === 'external'" :agent="store.view.agent" :id="store.view.id" :resume="store.view.resume" />
  <WorkspaceView v-else-if="store.view.kind === 'workspace'" />
  <TaskView v-else-if="store.view.kind === 'task'" />
  <UsageView v-else-if="store.view.kind === 'usage'" />
  <TeamView v-else-if="store.view.kind === 'team'" />
  <RaceView v-else-if="store.view.kind === 'race'" />
  <AuditView v-else-if="store.view.kind === 'audit'" />
</template>
