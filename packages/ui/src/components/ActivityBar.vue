<script setup lang="ts">
import { CircleHelp, Ellipsis, FolderTree, History, Gauge, Layers, ListChecks, MessageCircleMore, Plus, Settings, WifiOff, type LucideIcon, Users } from "@lucide/vue";
import { refDebounced } from "@vueuse/core";
import AccountMenu from "./AccountMenu.vue";
import StateBadge from "./StateBadge.vue";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { activityItems } from "@/extensions/host";
import { ATTENTION_LABEL, TONE_CLASS, railSessions, sessionTone } from "@/lib/attention";
import { activate, activityHidden, hideItem, hiddenItems, isActive, moveItem, showItem, sidePanelShown, visibleItems } from "@/lib/activity";
import { menu, openMenu } from "@/lib/contextmenu";
import { iconFor } from "@/lib/icons";
import { askNewSession } from "@/lib/newsession";
import { sessionMenu } from "@/lib/sessionmenu";
import { inDesktopApp, modKey } from "@/lib/titlebar";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

/** The narrow bar on the far left: one icon per view of the side panel (core ones, then extensions'), the app's own pages at the bottom. */
const store = useMaalem();
const { t } = useI18n();
// only a cut that lasts is worth an icon: not the first moment of a page, nor a quick reconnection
const offline = refDebounced(computed(() => !store.connected), 1500);
const CORE_ICONS: Record<string, LucideIcon> = { explorer: FolderTree, tasks: ListChecks, messages: MessageCircleMore };
const mod = modKey;

const items = computed(() =>
  visibleItems.value.map((i, n) => {
    const ext = activityItems.value.find((x) => x.key === i.key);
    // messages wait in the thread, contract proposals on their task's page
    const badge = i.key === "tasks" ? store.pendingHandoffs.filter((h) => h.kind !== "message").length : i.key === "messages" ? store.pendingHandoffs.filter((h) => h.kind === "message").length : ext?.badge?.();
    return { ...i, icon: ext ? iconFor(ext.icon) : CORE_ICONS[i.key]!, badge: badge || undefined, pulse: false, shortcut: n < 9 ? `${mod}${n + 1}` : "" };
  }),
);

// the session at the top of the bar: the panel with the list of sessions and the files (its views are in the session header)
const current = computed(() => store.selected);
const onEscape = (e: KeyboardEvent) => {
  if (e.key !== "Escape" || e.defaultPrevented) return; // a menu or a field on top closes first
  tip.value = null;
  accountOpen.value = false;
};
onMounted(() => addEventListener("keydown", onEscape));
onBeforeUnmount(() => removeEventListener("keydown", onEscape));

// the sessions are always one click away (the Workspace panel holds files, not sessions): a pastille each, coloured by what it does or waits on
const rail = computed(() =>
  !store.workspace
    ? []
    : railSessions(store.wsSessions, store.selectedId ?? "").map((s) => {
        const item = store.attention.find((a) => a.sessionId === s.id);
        const tone = sessionTone(s, item);
        const said = item ? ATTENTION_LABEL[item.kind] : t(`stateBadge.${s.state}`);
        return { id: s.id, title: s.title, initial: [...s.title.trim()][0]?.toUpperCase() ?? "?", tone, label: `${s.title} · ${said}`, current: s.id === store.selectedId && store.view.kind === "session", session: s };
      }),
);
const newTip = computed(() => (inDesktopApp ? `${t("sessionPicker.newSession")} (${mod}N)` : t("sessionPicker.newSession")));

const restItems = computed(() => items.value.filter((i) => i.key !== "explorer"));

const dragging = ref("");
const over = ref("");
const drop = (before: string) => {
  if (dragging.value && dragging.value !== before) moveItem(dragging.value, before);
  dragging.value = over.value = "";
};
function itemMenu(e: MouseEvent, key: string, label: string) {
  openMenu(e, [
    items.value.length > 1 && { label: t("activityBar.hide", { label }), action: () => hideItem(key) },
    ...hiddenItems.value.map((h) => ({ label: t("activityBar.show", { label: h.label }), action: () => showItem(h.key) })),
  ]);
}
const overflow = (e: MouseEvent) => openMenu(e, hiddenItems.value.map((h) => ({ label: t("activityBar.show", { label: h.label }), action: () => showItem(h.key) })));
const initial = computed(() => (store.me?.name ?? "?").trim().charAt(0).toUpperCase());
const accountOpen = ref(false);
const pageBtn = (kind: string) => cn('relative grid size-10 shrink-0 place-items-center [@media(max-height:820px)]:size-8 rounded-md text-muted-foreground transition-colors hover:text-foreground', store.view.kind === kind && 'text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded before:bg-primary');
// the name of the icon under the mouse, at once: the browser's own tooltip comes too late to read a column of icons
const tip = ref<{ text: string; y: number } | null>(null);
function showTip(e: Event) {
  if (menu.value) return void (tip.value = null); // it would show through the menu
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
  const r = b?.getBoundingClientRect();
  tip.value = b && r ? { text: b.dataset.tip!, y: r.top + r.height / 2 } : null;
}
</script>

<template>
  <nav :class="cn('window-rail flex h-full w-12 shrink-0 flex-col items-center border-r bg-card/40 py-1', !sidePanelShown() && 'window-rail-alone')" :aria-label="t('activityBar.label')" @mouseover="showTip" @focusin="showTip" @mouseleave="tip = null" @focusout="tip = null" @click="tip = null">
    <div class="relative flex shrink-0 flex-col items-center">
      <button type="button" :class="cn('relative grid size-10 shrink-0 place-items-center [@media(max-height:820px)]:size-8 rounded-md text-muted-foreground transition-colors hover:text-foreground', isActive('explorer') && 'bg-accent text-foreground')" :data-tip="t('activityBar.sessionsAndFiles')" :aria-label="t('activityBar.sessionsAndFiles') + (current ? ` · ${t('activityBar.sessionNamed', { title: current.title })}` : '')" :aria-expanded="isActive('explorer')" @click="activate('explorer')">
        <Layers class="size-5" />
        <StateBadge v-if="current" :state="current.state" class="absolute bottom-1 right-1 rounded-full bg-card [&_svg]:size-3" />
        <span v-if="store.attention.length" :class="cn('absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.625rem] font-medium leading-4 text-primary-foreground', store.pendingTotal > 0 && 'animate-pulse bg-amber-500 text-black')">{{ store.attention.length > 99 ? "99+" : store.attention.length }}</span>
      </button>
    </div>
    <div class="flex min-h-0 w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto overflow-x-hidden [scrollbar-width:none]">
      <template v-if="store.workspace">
        <button type="button" class="grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground [@media(max-height:820px)]:size-8" :data-tip="newTip" :aria-label="t('sessionPicker.newSession')" @click="askNewSession()"><Plus class="size-5" /></button>
        <ul class="flex shrink-0 flex-col items-center gap-1" :aria-label="t('activityBar.sessionRail')">
          <li v-for="p in rail" :key="p.id">
            <button
              type="button"
              :data-tip="p.label"
              :aria-label="p.label"
              :aria-current="p.current ? 'page' : undefined"
              :class="cn('relative grid size-8 place-items-center rounded-md bg-accent/60 text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground', p.current && 'bg-accent text-foreground ring-2 ring-primary/70')"
              @click="store.select(p.id)"
              @contextmenu="openMenu($event, sessionMenu(p.session, { where: 'list' }))"
            >
              {{ p.initial }}
              <span :class="cn('absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-card', TONE_CLASS[p.tone].dot, p.tone === 'waiting' && 'animate-pulse motion-reduce:animate-none')" />
            </button>
          </li>
        </ul>
      </template>
      <hr class="my-1 w-8 shrink-0 border-border" />
      <button
        v-for="i in restItems"
        :key="i.key"
        type="button"
        draggable="true"
        :data-tip="i.shortcut ? `${i.label} (${i.shortcut})` : i.label"
        :aria-label="i.label"
        :aria-pressed="isActive(i.key)"
        :class="cn('relative grid size-10 shrink-0 place-items-center [@media(max-height:820px)]:size-8 rounded-md text-muted-foreground transition-colors hover:text-foreground', isActive(i.key) && 'text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded before:bg-primary', over === i.key && 'bg-accent')"
        @click="activate(i.key)"
        @contextmenu="itemMenu($event, i.key, i.label)"
        @dragstart="dragging = i.key"
        @dragover.prevent="over = i.key"
        @dragleave="over = ''"
        @drop.prevent="drop(i.key)"
        @dragend="dragging = over = ''"
      >
        <component :is="i.icon" class="size-5" />
        <span v-if="i.badge" :class="cn('absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.625rem] font-medium leading-4 text-primary-foreground', i.pulse && 'animate-pulse bg-amber-500 text-black')">{{ i.badge > 99 ? "99+" : i.badge }}</span>
      </button>
      <button v-if="activityHidden.length && hiddenItems.length" type="button" class="grid size-10 shrink-0 place-items-center [@media(max-height:820px)]:size-8 rounded-md text-muted-foreground hover:text-foreground" :data-tip="t('activityBar.hiddenIcons')" @click="overflow"><Ellipsis class="size-5" /></button>
    </div>
    <div class="flex shrink-0 flex-col items-center gap-0.5 border-t pt-1">
      <span v-if="offline && !store.connected" role="status" class="grid size-10 shrink-0 place-items-center [@media(max-height:820px)]:size-8 text-red-500" :data-tip="t('activityBar.offline')" :aria-label="t('activityBar.offline')"><WifiOff class="size-5" /></span>
      <button type="button" :class="pageBtn('help')" :data-tip="t('activityBar.help')" :aria-label="t('activityBar.help')" @click="store.view = { kind: 'help' }"><CircleHelp class="size-5" /></button>
      <button v-if="store.isAdmin && store.withHistory.length" type="button" :class="pageBtn('history')" :data-tip="t('activityBar.history')" :aria-label="t('activityBar.history')" @click="store.view = { kind: 'history' }"><History class="size-5" /></button>
      <button type="button" :class="pageBtn('usage')" :data-tip="t('activityBar.usage')" :aria-label="t('activityBar.usage')" @click="store.showUsage()"><Gauge class="size-5" /></button>
      <button type="button" :class="pageBtn('team')" :data-tip="t('activityBar.team')" :aria-label="t('activityBar.team')" @click="store.view = { kind: 'team' }"><Users class="size-5" /></button>
      <button type="button" :class="pageBtn('settings')" :data-tip="t('activityBar.settingsShortcut', { mod })" :aria-label="t('activityBar.settings')" @click="store.showSettings()"><Settings class="size-5" /></button>
      <button v-if="store.me" type="button" class="mt-1 grid size-7 place-items-center rounded-full bg-accent text-xs font-semibold hover:ring-2 hover:ring-ring/40" :data-tip="t('activityBar.signedIn', { name: store.me.name })" :aria-label="t('activityBar.account')" @click="accountOpen = !accountOpen">{{ initial }}</button>
      <template v-if="accountOpen">
        <div class="fixed inset-0 z-30" @click="accountOpen = false" />
        <div class="fixed bottom-2 left-14 z-40 max-h-[calc(100dvh-1rem)] w-80 overflow-y-auto rounded-lg border bg-popover shadow-xl" role="dialog" :aria-label="t('activityBar.account')"><AccountMenu @close="accountOpen = false" /></div>
      </template>
    </div>
    <div v-if="tip" aria-hidden="true" class="pointer-events-none fixed left-[3.25rem] z-50 -translate-y-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-lg" :style="{ top: `${tip.y}px` }">{{ tip.text }}</div>
  </nav>
</template>
