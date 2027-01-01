<script setup lang="ts">
import { SlidersHorizontal } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import PaneControls from "./PaneControls.vue";
import TabRow, { type RowTab } from "./TabRow.vue";
import { moreViews, proofViews, rowViews, toggleView, isShown } from "@/lib/sessionviews";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * The row under a session's title, always there, the pane open or not: the code and what serves to judge it, then the views this workspace chose or the
 * agent asked for, and at its end the buttons of the pane they open in. The others (Web, API, Terminal…) are named in "More", which also leads to that choice. A click opens a view in the pane beside the conversation, a click on the one shown puts it away.
 */
const { t } = useI18n();
const store = useMaalem();
const editor = useEditor();
const tabs = computed<RowTab[]>(() => rowViews.value.map((v, i) => ({ ...v, ...(v.asked ? { keep: true } : {}), ...(i === proofViews.value.length ? { separated: true } : {}) })));
const all = computed(() => [...rowViews.value, ...moreViews.value]);
const active = computed(() => all.value.find(isShown)?.key);
const also = computed(() => (store.isAdmin ? [{ label: t("sessionTabs.choose"), icon: SlidersHorizontal, action: () => store.showWorkspace("preview") }] : []));
const pick = (key: string) => {
  const view = all.value.find((v) => v.key === key);
  if (view) toggleView(view);
};
</script>

<template>
  <div class="flex shrink-0 border-b">
    <TabRow class="min-w-0 flex-1 border-b-0" :tabs="tabs" :more="moreViews" :also="also" :active="active" :label="t('sessionTabs.label')" @pick="pick" />
    <!-- the pane's buttons, over it; their room is kept while it is closed, so that the tabs do not move -->
    <div class="flex w-[4.75rem] shrink-0 items-center"><PaneControls v-if="editor.shownTab" /></div>
  </div>
</template>
