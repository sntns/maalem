<script setup lang="ts">
import { useI18n } from "vue-i18n";
import PageShell from "./PageShell.vue";
import TeamPanel from "./TeamPanel.vue";

/** The team as a page of its own (the account menu); the Workspace page has the same as a tab. */
const { t } = useI18n();
</script>

<template>
  <PageShell :title="t('team.title')"><TeamPanel /></PageShell>
</template>
