<script setup lang="ts">
import { useI18n } from "vue-i18n";
import Loading from "./Loading.vue";
import Onboarding from "./Onboarding.vue";
import WorkspaceWelcome from "./WorkspaceWelcome.vue";
import { wizardOpen } from "@/lib/onboarding";
import { useMaalem } from "@/stores/maalem";

/** What stands where a workspace's pages would be while there is none to show: the list is loading, or there is no workspace yet. */
const store = useMaalem();
const { t } = useI18n();
</script>

<template>
  <Loading v-if="!store.workspacesLoaded" class="h-full" :label="t(store.connected ? 'transcriptView.load.workspaces' : 'transcriptView.load.connecting')" />
  <div v-else class="flex h-full flex-col">
    <div class="window-empty" />
    <div class="min-h-0 flex-1"><Onboarding v-if="wizardOpen" /><WorkspaceWelcome v-else /></div>
  </div>
</template>
