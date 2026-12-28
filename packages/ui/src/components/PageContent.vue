<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Plus } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import AgentHistory from "./AgentHistory.vue";
import AuditView from "./AuditView.vue";
import ExternalSession from "./ExternalSession.vue";
import GettingStarted from "./GettingStarted.vue";
import MessagesPanel from "./MessagesPanel.vue";
import PageShell from "./PageShell.vue";
import RaceView from "./RaceView.vue";
import SettingsView from "./SettingsView.vue";
import TaskList from "./TaskList.vue";
import TaskView from "./TaskView.vue";
import TeamView from "./TeamView.vue";
import UsageView from "./UsageView.vue";
import WorkspaceGate from "./WorkspaceGate.vue";
import WorkspaceView from "./WorkspaceView.vue";
import { Button } from "@/components/ui/button";
import { openItem } from "@/extensions/host";
import { gated } from "@/lib/gate";
import { useMaalem } from "@/stores/maalem";

/** Every page that is not a session, for the desktop and the phone alike. A new page is added here, once. */
const store = useMaalem();
const { t } = useI18n();
const extItem = computed(() => (store.view.kind === "ext" ? openItem(store.view.key) : undefined));
const extView = computed(() => (extItem.value === "gone" ? undefined : extItem.value));
// the page of an extension that has no place in this workspace (no repository on its forge): back to the sessions
watch(extItem, (i) => i === "gone" && (store.view = { kind: "session" }), { immediate: true });
const addingTask = ref(false);
</script>

<template>
  <component :is="extView.view" v-if="extView?.view" :key="extView.key" :api="extView.api" />
  <!-- an extension's list (a phone shows it as one of its list pages) -->
  <PageShell v-else-if="extView?.panel" :title="extView.label"><component :is="extView.panel" :key="extView.key" :api="extView.api" /></PageShell>
  <!-- the settings stay reachable with no workspace -->
  <SettingsView v-else-if="store.view.kind === 'settings'" />
  <WorkspaceGate v-else-if="gated(store)" />
  <PageShell v-else-if="store.view.kind === 'help'" :title="t('gettingStarted.title')"><GettingStarted /></PageShell>
  <AgentHistory v-else-if="store.view.kind === 'history'" class="h-full overflow-y-auto" />
  <ExternalSession v-else-if="store.view.kind === 'external'" :agent="store.view.agent" :id="store.view.id" :resume="store.view.resume" />
  <WorkspaceView v-else-if="store.view.kind === 'workspace'" />
  <PageShell v-else-if="store.view.kind === 'messages'" :title="t('activity.messages')"><MessagesPanel class="-mx-3 -mt-2" /></PageShell>
  <PageShell v-else-if="store.view.kind === 'tasks'" :title="t('activity.tasks')">
    <template #actions><Button size="sm" @click="addingTask = !addingTask"><Plus class="size-3.5" /> {{ t("sessionSidebar.newTask") }}</Button></template>
    <TaskList v-model:adding="addingTask" class="-mx-3" />
  </PageShell>
  <TaskView v-else-if="store.view.kind === 'task'" />
  <UsageView v-else-if="store.view.kind === 'usage'" />
  <TeamView v-else-if="store.view.kind === 'team'" />
  <RaceView v-else-if="store.view.kind === 'race'" />
  <AuditView v-else-if="store.view.kind === 'audit'" />
</template>
