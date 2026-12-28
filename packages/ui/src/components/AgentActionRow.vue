<script setup lang="ts">
import { Bot } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import HandoffCard from "./HandoffCard.vue";
import RequestAnswer from "./RequestAnswer.vue";
import { mergeAsked, requestSaid } from "@/lib/requests";
import type { TranscriptItem } from "@/lib/transcript";
import { useMaalem } from "@/stores/maalem";

/** One line of the transcript for what an agent did to another session (or, on a sub-session, who started it). */
const props = defineProps<{ item: Extract<TranscriptItem, { kind: "agentAction" }> }>();
const { t, te } = useI18n();
const store = useMaalem();
const title = computed(() => (props.item.session ? store.sessionLabel(props.item.session) : ""));
// an action this page does not know (a newer daemon) still reads as something done to that session
const what = computed(() => (props.item.action ? t(te(`agentRow.action.${props.item.action}`) ? `agentRow.action.${props.item.action}` : "agentRow.action.unknown", { title: title.value }) : ""));
/** The request while it waits: it is answered here. */
const request = computed(() => (props.item.role === "held" ? store.pendingHandoffs.find((h) => h.id === props.item.id) : undefined));
const merge = computed(() => !!request.value && !!mergeAsked(request.value));
const text = computed(() => {
  const i = props.item;
  if (request.value && merge.value) return requestSaid(request.value);
  switch (i.role) {
    case "spawned": return t("agentRow.spawned", { title: title.value });
    case "spawnedBy": return t("agentRow.spawnedBy", { title: title.value, name: i.onBehalfOf ? store.userName(i.onBehalfOf) : "?" });
    case "held": return t("agentRow.held", { what: what.value });
    case "refused": return t("agentRow.refused", { what: what.value });
    case "withdrawn": return t("agentRow.withdrawn", { what: what.value });
    case "failed": return t("agentRow.failed", { what: what.value, message: i.message ?? "" });
    default: return i.approvedBy ? t("agentRow.approved", { name: store.userName(i.approvedBy), what: what.value }) : t("agentRow.done", { what: what.value });
  }
});
const canOpen = computed(() => !!props.item.session && props.item.session !== store.selectedId && store.sessions.some((s) => s.id === props.item.session));
</script>

<template>
  <!-- what an agent wants to do is read whole before it is answered -->
  <HandoffCard v-if="request && !merge" :handoff="request" />
  <p v-else class="flex w-fit max-w-full flex-wrap items-center gap-x-1.5 text-xs" :class="item.role === 'failed' ? 'text-red-300' : item.role === 'held' ? 'text-amber-300' : 'text-muted-foreground'">
    <Bot class="size-3.5 shrink-0" />
    <span class="min-w-0 break-words">{{ text }}</span>
    <template v-if="canOpen"> · <button type="button" class="shrink-0 text-sky-400 hover:underline" @click="store.select(item.session!)">{{ t("agentRow.open") }}</button></template>
    <RequestAnswer v-if="request && merge" class="ml-1.5" :request="request" />
  </p>
</template>
