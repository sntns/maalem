<script setup lang="ts">
import { AppWindow, ChevronDown, Laptop, Plus, SlidersHorizontal, X } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import SelectMenu from "@/components/SelectMenu.vue";
import { toast } from "vue-sonner";
import { openMenuUnder } from "@/lib/contextmenu";
import { isMobile } from "@/lib/mobile";
import { useRoute } from "@/lib/useroute";
import { lookForWindows, otherWindows, showWindow, windowKey } from "@/lib/windows";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

/**
 * The workspace of this window, as the title of the left column (of the page on a phone): its menu changes workspace, saying what waits in each, and opens the settings of this one.
 * Through the hosted service it also lists the workspaces of the person's other daemons. It is also where a machine that
 * is not this one is named, and where a late, unencrypted or lost connection is told (an icon; nothing when all is well).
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
/** What a line says beside the name: what waits there, else what ended unseen, else how many sessions are open. */
function said(workspace: string, daemon?: string) {
  const c = store.countsOf(workspace, daemon);
  if (!c) return {};
  if (c.waiting) return { hint: t("workspaceSelect.waiting", { count: c.waiting }, c.waiting), waits: true };
  if (c.done) return { hint: t("workspaceSelect.done", { count: c.done }, c.done) };
  return { hint: t("workspaceSelect.sessions", { count: c.sessions }, c.sessions) };
}
/**
 * The window of a workspace: whether it has one already is read while the menu is open (it is asked for as it opens). Not on a
 * phone, which has no windows, nor for the workspace of this very window.
 */
const line = (workspace: string, daemon: string | undefined, name: string, x: { hint?: string; waits?: boolean }) => {
  const elsewhere = () => otherWindows.value.has(windowKey(workspace, daemon));
  return {
    label: name,
    ...(x.waits ? { waits: true } : {}),
    get hint() { return [elsewhere() && t("workspaceSelect.hasWindow"), x.hint].filter(Boolean).join(" · "); },
    ...(isMobile.value ? {} : { aside: { get label() { return t(elsewhere() ? "workspaceSelect.showWindow" : "workspaceSelect.openInWindow"); }, icon: AppWindow, action: () => store.openWorkspaceWindow(workspace, daemon) } }),
  };
};
/** Something waits in a workspace that is not on screen. */
const waiting = computed(() => store.elsewhere.some((i) => i.kind !== "done"));
const route = useRoute();
const reached = computed(() => store.isRemote);
const explain = () => toast(store.remoteName, { description: [route.message.value, route.detail.value].filter(Boolean).join("\n"), classes: { description: "whitespace-pre-line" } });
const header = (label: string) => ({ label, icon: Laptop, disabled: true, action: () => {} });
const lines = () => [
  reached.value
    ? { label: here.value ?? store.remoteName, icon: route.icon.value, hint: route.label.value, action: explain }
    : here.value !== undefined && header(here.value),
  ...store.workspaces.map((w) => (w.id === store.workspace?.id
    ? { label: w.name, current: true, ...said(w.id), action: () => {} }
    : Object.assign(line(w.id, store.currentDaemon, w.name, said(w.id)), { action: () => showWindow(w.id, store.currentDaemon) || store.openWorkspace(w.id) }))),
  ...others.value.flatMap((d) => [
    { separator: true as const },
    header(d.online ? d.name : `${d.name} · ${t("relay.offline")}`),
    // the daemon's name again beside each: a filtered menu drops the headers
    ...d.workspaces.map((w) => {
      const x = said(w.id, d.id);
      return Object.assign(line(w.id, d.id, w.name, { ...x, hint: x.hint ? `${x.hint} · ${d.name}` : d.name }), { disabled: !d.online, action: () => showWindow(w.id, d.id) || store.switchDaemon(d.id, w.id) });
    }),
  ]),
  { separator: true as const },
  // a phone has the Workspace page in its bottom bar
  !isMobile.value && !!store.workspace && { label: t("activityBar.workspaceSettings"), icon: SlidersHorizontal, action: () => store.showWorkspace() },
  store.isAdmin && { label: t("workspaceSelect.new"), icon: Plus, action: askName },
];
function menu(e: MouseEvent) {
  void lookForWindows();
  openMenuUnder(e, lines());
}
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
      <component :is="route.icon.value" v-if="reached && route.alert.value" class="size-3.5 shrink-0" :class="route.tone.value" role="img" :aria-label="route.message.value" :title="route.message.value" />
      <span v-if="waiting" class="size-2 shrink-0 rounded-full bg-amber-500" role="img" :aria-label="t('workspaceSelect.waitingElsewhere')" :title="t('workspaceSelect.waitingElsewhere')" />
      <ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  </div>
</template>
