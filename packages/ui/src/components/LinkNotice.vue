<script setup lang="ts">
import { WifiOff } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useMaalem } from "@/stores/maalem";

/** The connection is late or lost: the only place that says it (see lib/linkplace.ts). Nothing while all is well. */
const store = useMaalem();
const { t } = useI18n();
const state = computed(() => store.linkHealth.state);
</script>

<template>
  <p v-if="state !== 'ok'" role="status" class="flex items-center gap-2 text-[0.8125rem]" :class="state === 'offline' ? 'text-red-400' : 'text-amber-300'">
    <WifiOff class="size-4 shrink-0" aria-hidden="true" />{{ t(state === "offline" ? "linkHealth.offline" : "linkHealth.slow") }}
  </p>
</template>
