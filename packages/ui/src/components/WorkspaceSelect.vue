<script setup lang="ts">
import { AppWindow, Check, ChevronDown, FolderGit2, Laptop, Plus, X } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import SelectMenu from "@/components/SelectMenu.vue";
import { toast } from "vue-sonner";
import { openMenuUnder } from "@/lib/contextmenu";
import { isMobile } from "@/lib/mobile";
import { useRoute } from "@/lib/useroute";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

/**
 * The workspace of this window, as the title of the panel: its menu changes workspace and holds what one can do with it.
 * Through the hosted service it also lists the workspaces of the person's other daemons. On a phone, which has no status
 * bar, it says how the daemon is reached too.
 */
const store = useMaalem();
const { t } = useI18n();
const newWorkspace = ref("");
const creatingWorkspace = ref(false);
/** The daemon to create it on: the one on screen unless another is picked. */
const target = ref("");
const targets = computed(() => (store.currentDaemon ? (store.relay?.daemons ?? []).filter((d) => d.online || d.id === store.currentDaemon) : []));
function askName() {
  target.value = store.currentDaemon ?? "";
  creatingWorkspace.value = true;
}
function addWorkspace() {
  if (!newWorkspace.value.trim()) return;
  store.createWorkspaceOn(target.value || undefined, newWorkspace.value.trim());
  newWorkspace.value = "";
  creatingWorkspace.value = false;
}
const others = computed(() => (store.currentDaemon ? (store.relay?.daemons ?? []).filter((d) => d.id !== store.currentDaemon && d.workspaces.length) : []));
const here = computed(() => (others.value.length ? store.relay?.daemons.find((d) => d.id === store.currentDaemon)?.name : undefined));
// the service only says what the daemons hold when asked (the store asks again from time to time)
onMounted(() => store.relay && void store.refreshDaemons());
/** How many things wait in a workspace one is not looking at. */
const count = (daemon: string | undefined, workspace: string) => (daemon ? store.elsewhereCount(daemon, workspace) : 0);
const waiting = computed(() => (store.relay?.daemons ?? []).some((d) => d.workspaces.some((w) => count(d.id, w.id))));
const route = useRoute();
const reached = computed(() => isMobile.value && store.isRemote);
const explain = () => toast(store.remoteName, { description: route.detail.value, classes: { description: "whitespace-pre-line" } });
const header = (label: string) => ({ label, icon: Laptop, disabled: true, action: () => {} });
const menu = (e: MouseEvent) =>
  openMenuUnder(e, [
    reached.value
      ? { label: here.value ?? store.remoteName, icon: route.icon.value, hint: route.label.value, action: explain }
      : here.value !== undefined && header(here.value),
    ...store.workspaces.map((w) => ({ label: w.name, ...(w.id === store.workspace?.id ? { icon: Check } : {}), ...(count(store.currentDaemon, w.id) ? { hint: `● ${count(store.currentDaemon, w.id)}` } : {}), action: () => store.openWorkspace(w.id) })),
    ...others.value.flatMap((d) => [
      { separator: true as const },
      header(d.online ? d.name : `${d.name} · ${t("relay.offline")}`),
      // the daemon's name again beside each: a filtered menu drops the headers
      ...d.workspaces.map((w) => ({ label: w.name, hint: count(d.id, w.id) ? `● ${count(d.id, w.id)} · ${d.name}` : d.name, disabled: !d.online, action: () => store.switchDaemon(d.id, w.id) })),
    ]),
    { separator: true },
    store.workspace && { label: t("explorer.manageRepos"), icon: FolderGit2, action: () => store.showWorkspace("repos") },
    store.workspace && { label: t("workspaceSelect.openInWindow"), icon: AppWindow, action: () => store.openWorkspaceWindow(store.workspace!.id) },
    store.isAdmin && { label: t("workspaceSelect.new"), icon: Plus, action: askName },
  ]);
</script>

<template>
  <div v-if="store.workspaces.length || others.length" class="min-w-0 flex-1">
    <form v-if="creatingWorkspace" class="flex flex-col gap-1 py-1" @submit.prevent="addWorkspace">
      <SelectMenu v-if="targets.length > 1" v-model="target" :label="t('workspaceSelect.daemon')" :options="targets.map((d) => ({ value: d.id, label: d.name }))" class="h-7 w-full" />
      <div class="flex items-center gap-1">
        <!-- with a daemon to pick, leaving the field must not close the form: it has its own button then -->
        <input v-model="newWorkspace" @vue:mounted="$event.el.focus()" :placeholder="t('workspaceSelect.namePlaceholder')" class="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs" @keydown.esc.prevent="creatingWorkspace = false" @blur="targets.length > 1 || (creatingWorkspace = false)" />
        <button v-if="targets.length > 1" type="button" class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent" :aria-label="t('common.close')" @click="creatingWorkspace = false"><X class="size-4" /></button>
      </div>
    </form>
    <button v-else type="button" class="-ml-1.5 flex h-7 max-w-full items-center gap-1.5 rounded-md px-1.5 text-sm font-semibold hover:bg-accent" :title="t('workspaceSelect.label')" :aria-label="`${t('workspaceSelect.label')}: ${store.workspace?.name ?? ''}`" aria-haspopup="menu" @click="menu">
      <span class="truncate">{{ store.workspace?.name ?? t("workspaceSelect.label") }}</span>
      <span v-if="here" class="truncate text-xs font-normal text-muted-foreground">{{ here }}</span>
      <component :is="route.icon.value" v-if="reached" class="size-3.5 shrink-0" :class="route.tone.value" :aria-label="route.label.value" />
      <span v-if="waiting" class="size-2 shrink-0 rounded-full bg-amber-500" />
      <ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  </div>
</template>
