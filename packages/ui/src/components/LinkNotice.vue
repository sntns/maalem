<script setup lang="ts">
import { WifiOff } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { LinkHealth } from "@/lib/connection";

/** Shown where the agent is said to be at work: what is late is the connection, not the agent. A still pill; the sentence is in its tooltip. */
const props = defineProps<{ health: Exclude<LinkHealth, { state: "ok" }> }>();
const { t } = useI18n();
const detail = computed(() => (props.health.state === "offline" ? t("linkHealth.offlineDetail") : t("linkHealth.slowDetail", { seconds: props.health.seconds })));
</script>

<template>
  <div role="status" class="flex">
    <span class="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium" :class="health.state === 'offline' ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400' : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'" :title="detail">
      <span class="sr-only">{{ detail }}</span>
      <WifiOff v-if="health.state === 'offline'" class="size-3.5 shrink-0" aria-hidden="true" />
      <!-- signal bars, one lit out of three -->
      <span v-else class="flex h-3 shrink-0 items-end gap-0.5" aria-hidden="true">
        <span class="h-1 w-[3px] rounded-sm bg-current" />
        <span class="h-2 w-[3px] rounded-sm bg-current opacity-25" />
        <span class="h-3 w-[3px] rounded-sm bg-current opacity-25" />
      </span>
      <span aria-hidden="true">{{ t(health.state === "offline" ? "linkHealth.offline" : "linkHealth.slow") }}</span>
      <span v-if="health.state === 'slow'" class="tabular-nums opacity-70" aria-hidden="true">{{ health.seconds }} s</span>
    </span>
  </div>
</template>
