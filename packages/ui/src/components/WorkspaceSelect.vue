<script setup lang="ts">
import { AppWindow, Check, ChevronDown, FolderGit2, Laptop, Plus } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { openMenuUnder } from "@/lib/contextmenu";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

/**
 * The workspace of this window, as the title of the panel: its menu changes workspace and holds what one can do with it.
 * Through the hosted service it also lists the workspaces of the person's other daemons.
 */
const store = useMaalem();
const { t } = useI18n();
const newWorkspace = ref("");
const creatingWorkspace = ref(false);
function addWorkspace() {
  if (!newWorkspace.value.trim()) return;
  store.createWorkspace(newWorkspace.value.trim());
  newWorkspace.value = "";
  creatingWorkspace.value = false;
}
const others = computed(() => (store.currentDaemon ? (store.relay?.daemons ?? []).filter((d) => d.id !== store.currentDaemon && d.workspaces.length) : []));
const here = computed(() => (others.value.length ? store.relay?.daemons.find((d) => d.id === store.currentDaemon)?.name : undefined));
// the service only says what the daemons hold when asked
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  if (!store.relay) return;
  void store.refreshDaemons();
  timer = setInterval(() => document.visibilityState === "visible" && void store.refreshDaemons(), 30_000);
});
onBeforeUnmount(() => clearInterval(timer));
const header = (label: string) => ({ label, icon: Laptop, disabled: true, action: () => {} });
const menu = (e: MouseEvent) =>
  openMenuUnder(e, [
    here.value !== undefined && header(here.value),
    ...store.workspaces.map((w) => ({ label: w.name, ...(w.id === store.workspace?.id ? { icon: Check } : {}), action: () => store.openWorkspace(w.id) })),
    ...others.value.flatMap((d) => [
      { separator: true as const },
      header(d.online ? d.name : `${d.name} · ${t("relay.offline")}`),
      // the daemon's name again beside each: a filtered menu drops the headers
      ...d.workspaces.map((w) => ({ label: w.name, hint: d.name, disabled: !d.online, action: () => store.switchDaemon(d.id, w.id) })),
    ]),
    { separator: true },
    store.workspace && { label: t("explorer.manageRepos"), icon: FolderGit2, action: () => store.showWorkspace() },
    store.workspace && { label: t("workspaceSelect.openInWindow"), icon: AppWindow, action: () => store.openWorkspaceWindow(store.workspace!.id) },
    store.isAdmin && { label: t("workspaceSelect.new"), icon: Plus, action: () => (creatingWorkspace.value = true) },
  ]);
</script>

<template>
  <div v-if="store.workspaces.length || others.length" class="min-w-0 flex-1">
    <form v-if="creatingWorkspace" @submit.prevent="addWorkspace">
      <input v-model="newWorkspace" @vue:mounted="$event.el.focus()" :placeholder="t('workspaceSelect.namePlaceholder')" class="h-7 w-full rounded-md border bg-background px-2 text-xs" @keydown.esc.prevent="creatingWorkspace = false" @blur="creatingWorkspace = false" />
    </form>
    <button v-else type="button" class="-ml-1.5 flex h-7 max-w-full items-center gap-1.5 rounded-md px-1.5 text-sm font-semibold hover:bg-accent" :title="t('workspaceSelect.label')" :aria-label="`${t('workspaceSelect.label')}: ${store.workspace?.name ?? ''}`" aria-haspopup="menu" @click="menu">
      <span class="truncate">{{ store.workspace?.name ?? t("workspaceSelect.label") }}</span>
      <span v-if="here" class="truncate text-xs font-normal text-muted-foreground">{{ here }}</span>
      <ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  </div>
</template>
