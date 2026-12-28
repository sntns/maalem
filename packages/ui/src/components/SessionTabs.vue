<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import TabRow, { type RowTab } from "./TabRow.vue";
import { moreViews, proofViews, rowViews, toggleView, isShown } from "@/lib/sessionviews";

/**
 * The row under a session's title, always there, the pane open or not: the code and what serves to judge it, then the views the workspace chose (Web, API,
 * Terminal…). A click opens a view in the pane beside the conversation, a click on the one shown puts it away.
 */
const { t } = useI18n();
const tabs = computed<RowTab[]>(() => rowViews.value.map((v, i) => ({ ...v, ...(v.asked ? { keep: true } : {}), ...(i === proofViews.value.length ? { separated: true } : {}) })));
const all = computed(() => [...rowViews.value, ...moreViews.value]);
const active = computed(() => all.value.find(isShown)?.key);
const pick = (key: string) => {
  const view = all.value.find((v) => v.key === key);
  if (view) toggleView(view);
};
</script>

<template>
  <TabRow :tabs="tabs" :more="moreViews" :active="active" :label="t('sessionTabs.label')" @pick="pick" />
</template>
