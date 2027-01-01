<script setup lang="ts">
import { WifiOff } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useMaalem } from "@/stores/maalem";

/** The connection is late or lost: the only place that says it (see lib/linkplace.ts). Nothing while all is well. */
const store = useMaalem();
const { t } = useI18n();
const state = computed(() => store.linkHealth.state);
/** The machine this page is on, when the hosted service says it is not there: its name says more than "connection lost". */
const gone = computed(() => store.relay?.daemons.find((d) => d.id === store.currentDaemon && !d.online)?.name);
const said = computed(() => (state.value === "slow" ? t("linkHealth.slow") : gone.value ? t("machineAway.title", { name: gone.value }) : t("linkHealth.offline")));
</script>

<template>
  <p v-if="state !== 'ok'" role="status" class="flex items-center gap-2 text-[0.8125rem]" :class="state === 'offline' ? 'text-red-400' : 'text-amber-300'">
    <WifiOff class="size-4 shrink-0" aria-hidden="true" />{{ said }}
  </p>
</template>
