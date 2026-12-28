<script setup lang="ts">
import { ArrowLeft, ChevronRight, CircleHelp, Cloud, Gauge, History, LogOut, Pencil, Settings, Users } from "@lucide/vue";
import { computed, ref, type Component } from "vue";
import { useI18n } from "vue-i18n";
import AccountForm from "@/components/AccountForm.vue";
import { Button } from "@/components/ui/button";
import HostedService from "@/components/HostedService.vue";
import { modKey } from "@/lib/titlebar";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** The account's popover at the foot of the left column: who one is (name and email can be changed), the app's own pages, the hosted service (admins), back to the daemons, sign out. */
const store = useMaalem();
const { t } = useI18n();
const emit = defineEmits<{ close: [] }>();
interface Page { kind: string; label: string; icon: Component; shortcut?: string; open: () => void }
const pages = computed(() => {
  const all: (Page | false)[] = [
    { kind: "help", label: t("activityBar.help"), icon: CircleHelp, open: () => (store.view = { kind: "help" }) },
    store.isAdmin && store.withHistory.length > 0 && { kind: "history", label: t("activityBar.history"), icon: History, open: () => (store.view = { kind: "history" }) },
    { kind: "usage", label: t("activityBar.usage"), icon: Gauge, open: () => store.showUsage() },
    { kind: "team", label: t("activityBar.team"), icon: Users, open: () => (store.view = { kind: "team" }) },
    { kind: "settings", label: t("activityBar.settings"), icon: Settings, shortcut: `${modKey},`, open: () => store.showSettings() },
  ];
  return all.filter((p): p is Page => !!p);
});
const hosted = ref(false);
const editing = ref(false);
function run(action: () => void) {
  emit("close");
  action();
}
const item = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[0.84rem] hover:bg-accent";
</script>

<template>
  <div class="p-1.5">
    <AccountForm v-if="editing" :submit="t('account.save')" class="p-2.5" @saved="editing = false" @keydown.esc.stop.prevent="editing = false"><Button size="sm" variant="ghost" @click="editing = false">{{ t("account.cancel") }}</Button></AccountForm>
    <button v-else type="button" :class="item" :title="t('account.edit')" :aria-label="`${store.me?.name} · ${t('account.edit')}`" @click="editing = true">
      <span class="min-w-0 flex-1"><span class="block truncate font-semibold">{{ store.me?.name }}</span><span class="block truncate text-xs text-muted-foreground">{{ store.me?.email ?? t("account.noEmail") }}</span></span><Pencil class="size-4 shrink-0 text-muted-foreground" />
    </button>
    <div class="my-1.5 border-t" />
    <button v-for="p in pages" :key="p.kind" type="button" :class="cn(item, store.view.kind === p.kind && 'bg-accent font-semibold')" :aria-current="store.view.kind === p.kind ? 'page' : undefined" @click="run(p.open)">
      <component :is="p.icon" class="size-4 shrink-0 text-muted-foreground" /><span class="min-w-0 flex-1 truncate">{{ p.label }}</span><kbd v-if="p.shortcut" class="font-sans text-xs font-normal text-muted-foreground">{{ p.shortcut }}</kbd>
    </button>
    <div class="my-1.5 border-t" />
    <template v-if="store.isAdmin && !store.relay">
      <button type="button" :class="item" :aria-expanded="hosted" @click="hosted = !hosted"><Cloud class="size-4 shrink-0 text-muted-foreground" /><span class="min-w-0 flex-1 truncate">{{ t("hosted.title") }}</span><ChevronRight :class="cn('size-4 shrink-0 text-muted-foreground transition-transform', hosted && 'rotate-90')" /></button>
      <HostedService v-if="hosted" class="m-1.5" />
    </template>
    <button v-if="store.relay" type="button" :class="item" @click="run(() => store.leaveDaemon())"><ArrowLeft class="size-4 shrink-0 text-muted-foreground" />{{ t("relay.back") }}</button>
    <button type="button" :class="item" @click="store.logout()"><LogOut class="size-4 shrink-0 text-muted-foreground" />{{ t("activityBar.logout") }}</button>
  </div>
</template>
