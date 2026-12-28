<script setup lang="ts">
import { MessageSquare } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { openThread } from "@/lib/thread";
import { useMaalem } from "@/stores/maalem";

/** Messages this session's agent sent that wait for the person: decided in the shared thread, which this line opens. */
const { t } = useI18n();
const store = useMaalem();
const mine = computed(() => store.pendingHandoffs.filter((h) => h.kind === "message" && (h.from === store.selected?.id || (h.from.includes("@") && h.to === store.selected?.id))));
</script>

<template>
  <button v-if="mine.length" type="button" class="flex w-full shrink-0 items-center gap-1.5 border-b bg-sky-500/5 px-3 py-1.5 text-left text-xs text-sky-300 hover:bg-sky-500/10" @click="openThread(mine[0]!.id)">
    <MessageSquare class="size-3.5" /> {{ t(mine.every((h) => h.from.includes("@")) ? "sessionMessages.incoming" : "sessionMessages.pending", { count: mine.length }, mine.length) }} · {{ t("transcriptView.seeThread") }}
  </button>
</template>
