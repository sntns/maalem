<script setup lang="ts">
import { Bot } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { TranscriptItem } from "@/lib/transcript";
import { useMaalem } from "@/stores/maalem";

/** One line of the transcript for what an agent did to another session (or, on a sub-session, who started it). */
const props = defineProps<{ item: Extract<TranscriptItem, { kind: "agentAction" }> }>();
const { t } = useI18n();
const store = useMaalem();
const title = computed(() => (props.item.session ? store.sessionLabel(props.item.session) : ""));
const what = computed(() => (props.item.action ? t(`agentRow.action.${props.item.action}`, { title: title.value }) : ""));
const text = computed(() => {
  const i = props.item;
  switch (i.role) {
    case "spawned": return t("agentRow.spawned", { title: title.value });
    case "spawnedBy": return t("agentRow.spawnedBy", { title: title.value, name: i.onBehalfOf ? store.userName(i.onBehalfOf) : "?" });
    case "held": return t("agentRow.held", { what: what.value });
    case "failed": return t("agentRow.failed", { what: what.value, message: i.message ?? "" });
    default: return i.approvedBy ? t("agentRow.approved", { name: store.userName(i.approvedBy), what: what.value }) : t("agentRow.done", { what: what.value });
  }
});
const canOpen = computed(() => !!props.item.session && store.sessions.some((s) => s.id === props.item.session));
</script>

<template>
  <p class="flex w-fit max-w-full flex-wrap items-center gap-x-1.5 text-xs" :class="item.role === 'failed' ? 'text-red-300' : item.role === 'held' ? 'text-amber-300' : 'text-muted-foreground'">
    <Bot class="size-3.5 shrink-0" />
    <span class="min-w-0 break-words">{{ text }}</span>
    <template v-if="canOpen"> · <button type="button" class="shrink-0 text-sky-400 hover:underline" @click="store.select(item.session!)">{{ t("agentRow.open") }}</button></template>
  </p>
</template>
