<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import PageShell from "./PageShell.vue";
import TeamPanel from "./TeamPanel.vue";
import { useMaalem } from "@/stores/maalem";

/** The team as a page of its own (the account menu); the Workspace page has the same as a tab. */
const store = useMaalem();
const { t } = useI18n();
const count = computed(() => store.users.filter((u) => !u.revoked).length);
</script>

<template>
  <PageShell :title="t('team.title')" :context="t('team.context', { count }, count)"><TeamPanel /></PageShell>
</template>
