<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import PageShell from "./PageShell.vue";
import { Button } from "@/components/ui/button";
import { day, machineRows, moment } from "@/lib/machines";
import { useMaalem } from "@/stores/maalem";

/** The signed-in person's machines on the hosted service, and their workspaces to open. */
const store = useMaalem();
const { t } = useI18n();
const machines = computed(() => machineRows(store.relay?.daemons ?? []));
</script>

<template>
  <PageShell :title="t('relay.title')">
    <template #actions>
      <span v-if="store.relay" class="min-w-0 truncate text-[0.8125rem] text-muted-foreground max-md:flex-1">{{ store.relay.user.login }}</span>
      <Button size="sm" variant="ghost" @click="store.logout()">{{ t("relay.signOut") }}</Button>
    </template>
    <PageSection v-if="store.relay && !machines.length"><PageRow :label="t('relay.none')" :hint="t('relay.noneHelp')" /></PageSection>
    <section v-for="m in machines" :key="m.id" class="mt-6.5" :aria-label="m.name">
      <h2 class="mb-2 flex min-h-8 min-w-0 items-center gap-2 text-sm font-semibold" :class="!m.online && 'text-muted-foreground'">
        <span class="size-2 shrink-0 rounded-full" :class="m.online ? 'bg-emerald-500' : 'border border-muted-foreground'" role="img" :aria-label="t(m.online ? 'relay.online' : 'relay.offline')" />
        <span class="truncate">{{ m.name }}</span>
        <!-- only to tell it from another one of the same name -->
        <span v-if="m.addedAt" class="shrink-0 text-xs font-normal text-muted-foreground">{{ t("relay.added", { date: day(m.addedAt) }) }}</span>
      </h2>
      <div class="divide-y divide-border/80 rounded-xl border bg-card">
        <PageRow v-if="!m.online" :label="m.lastSeen ? t('relay.awaySince', { date: moment(m.lastSeen) }) : t('relay.away')" :hint="t('relay.awayHelp')" />
        <PageRow v-else-if="!m.workspaces.length" :label="t('relay.noWorkspace')"><Button size="sm" variant="outline" @click="store.chooseDaemon(m.id)">{{ t("relay.open") }}</Button></PageRow>
        <PageRow v-for="w in m.workspaces" :key="w.id" compact :label="w.name" :class="!m.online && 'text-muted-foreground'">
          <Button v-if="m.online" size="sm" variant="outline" :aria-label="t('relay.openWorkspace', { name: w.name })" @click="store.chooseDaemon(m.id, w.id)">{{ t("relay.open") }}</Button>
        </PageRow>
      </div>
    </section>
  </PageShell>
</template>
