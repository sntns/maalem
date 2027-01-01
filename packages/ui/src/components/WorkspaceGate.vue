<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import Loading from "./Loading.vue";
import MachineAway from "./MachineAway.vue";
import Onboarding from "./Onboarding.vue";
import WorkspaceWelcome from "./WorkspaceWelcome.vue";
import { machineAway } from "@/lib/machineaway";
import { wizardOpen } from "@/lib/onboarding";
import { useMaalem } from "@/stores/maalem";

/** What stands where a workspace's pages would be while there is none to show: the list is loading, or there is no workspace yet, or the machine does not answer. */
const store = useMaalem();
const { t } = useI18n();
// how long the page has been waiting for its machine: from when it lost it, or from its start
const now = ref(Date.now());
const since = ref(Date.now());
watch(() => store.connected, () => (since.value = now.value = Date.now()));
const clock = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(clock));
const away = computed(() => machineAway({ connected: store.connected, current: store.currentDaemon, daemons: store.relay?.daemons, waitedMs: now.value - since.value }));
</script>

<template>
  <MachineAway v-if="!store.workspacesLoaded && away" :away="away" />
  <Loading v-else-if="!store.workspacesLoaded" class="h-full" :label="t(store.connected ? 'transcriptView.load.workspaces' : 'transcriptView.load.connecting')" />
  <div v-else class="flex h-full flex-col">
    <div class="window-empty" />
    <div class="min-h-0 flex-1"><Onboarding v-if="wizardOpen" /><WorkspaceWelcome v-else /></div>
  </div>
</template>
