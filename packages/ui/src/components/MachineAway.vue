<script setup lang="ts">
import { Laptop, LoaderCircle } from "@lucide/vue";
import type { RelayDaemonInfo } from "@maalem/protocol";
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { workspaceThere, type MachineAway } from "@/lib/machineaway";
import { ago } from "@/lib/sessionmeta";
import { useMaalem } from "@/stores/maalem";

/**
 * In place of an endless "connecting": which machine does not answer, since when, and what can be done about it. Nothing is opened
 * without a click: the person may be about to turn that machine on.
 */
const props = defineProps<{ away: MachineAway }>();
const store = useMaalem();
const { t } = useI18n();
const seen = () => (props.away.lastSeen ? ago(props.away.lastSeen) : "");
const open = (d: RelayDaemonInfo) => store.switchDaemon(d.id, workspaceThere(d, new URLSearchParams(location.search).get("w")));
// it tries by itself all along: the button is for who has just turned the machine on, and says that something happens
const trying = ref(false);
function retry() {
  trying.value = true;
  store.retryConnection();
  setTimeout(() => (trying.value = false), 2500);
}
</script>

<template>
  <div class="flex h-full flex-col items-center justify-center overflow-y-auto p-6">
    <div role="status" class="flex w-full max-w-md flex-col gap-4">
      <div class="flex flex-col gap-1.5">
        <h1 class="text-lg font-semibold text-balance">{{ away.name ? t("machineAway.title", { name: away.name }) : t("machineAway.titleUnnamed") }}</h1>
        <p class="text-sm text-muted-foreground">{{ t(`machineAway.${away.reason}`) }}<template v-if="away.reason === 'offline' && seen()">{{ " " }}{{ t("machineAway.seen", { when: seen() }) }}</template></p>
        <p class="text-sm text-muted-foreground">{{ t("machineAway.safe") }}</p>
      </div>
      <ul v-if="away.others.length" class="flex flex-col divide-y overflow-hidden rounded-xl border bg-card" :aria-label="t('machineAway.others')">
        <li v-for="d in away.others" :key="d.id" class="flex items-center gap-3 px-3.5 py-2.5">
          <Laptop class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium">{{ d.name }}</span><span class="block truncate text-xs text-muted-foreground">{{ d.workspaces.map((w) => w.name).join(", ") || t("machineAway.empty") }}</span></span>
          <Button size="sm" :aria-label="t('machineAway.openOne', { name: d.name })" @click="open(d)">{{ t("relay.open") }}</Button>
        </li>
      </ul>
      <div class="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" :disabled="trying" @click="retry"><LoaderCircle v-if="trying" class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{{ t(trying ? "machineAway.trying" : "machineAway.retry") }}</Button>
        <Button v-if="store.relay" size="sm" variant="ghost" @click="store.leaveDaemon()">{{ t("machineAway.all") }}</Button>
      </div>
    </div>
  </div>
</template>
