<script setup lang="ts">
import { Ellipsis, ListChecks, MessageSquare, PanelLeftClose, Plus, Search, SlidersHorizontal, WifiOff } from "@lucide/vue";
import { refDebounced } from "@vueuse/core";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import AccountMenu from "./AccountMenu.vue";
import AttentionList from "./AttentionList.vue";
import WorkspaceSelect from "./WorkspaceSelect.vue";
import { activityItems } from "@/extensions/host";
import { ATTENTION_LABEL, TONE_CLASS, railSessions, sessionTone } from "@/lib/attention";
import { activate, hiddenItems, hideItem, isActive, moveItem, showItem, toggleNav, visibleItems } from "@/lib/activity";
import { openMenu } from "@/lib/contextmenu";
import { iconFor } from "@/lib/icons";
import { askNewSession } from "@/lib/newsession";
import { paletteAsked } from "@/lib/palette";
import { sessionMenu } from "@/lib/sessionmenu";
import { sessionTree } from "@/lib/sessiontree";
import { inDesktopApp, modKey } from "@/lib/titlebar";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * The one column at the left of a desktop: the workspace (its name changes it), one list of what it holds (a new
 * session, the search, messages, tasks, the extensions' pages, its settings), the sessions, and at the foot what waits on the person and
 * the account. Everything here has its name written.
 */
const store = useMaalem();
const { t } = useI18n();
// only a cut that lasts is worth a line: not the first moment of a page, nor a quick reconnection
const offline = refDebounced(computed(() => !store.connected), 1500);

const sessions = computed(() =>
  sessionTree(railSessions(store.wsSessions, store.selectedId ?? "")).map(({ session: s, depth }) => {
    const item = store.attention.find((a) => a.sessionId === s.id);
    const unread = store.unreadTurnsOf(s);
    const said = item ? ATTENTION_LABEL[item.kind] : t(`stateBadge.${s.state}`);
    return { session: s, depth: Math.min(depth, 3), tone: sessionTone(s, item), unread, state: unread ? `${said}, ${t("sessionHeader.unread", { count: unread }, unread)}` : said, current: s.id === store.selectedId && store.view.kind === "session" };
  }),
);
const items = computed(() =>
  visibleItems.value.map((i, n) => {
    // messages wait in the thread, contract proposals on their task's page
    const ext = activityItems.value.find((x) => x.key === i.key);
    const badge = i.key === "tasks" ? store.pendingHandoffs.filter((h) => h.kind !== "message").length : i.key === "messages" ? store.pendingHandoffs.filter((h) => h.kind === "message").length : ext?.badge?.();
    return { ...i, icon: i.key === "messages" ? MessageSquare : i.key === "tasks" ? ListChecks : iconFor(ext?.icon), badge, shortcut: n < 9 ? `${modKey}${n + 1}` : "" };
  }),
);

const dragging = ref("");
const over = ref("");
function drop(before: string) {
  if (dragging.value && dragging.value !== before) moveItem(dragging.value, before);
  dragging.value = over.value = "";
}
const showHidden = () => hiddenItems.value.map((h) => ({ label: t("activityBar.show", { label: h.label }), action: () => showItem(h.key) }));
const itemMenu = (e: MouseEvent, key: string, label: string) => openMenu(e, [items.value.length > 1 && { label: t("activityBar.hide", { label }), action: () => hideItem(key) }, ...showHidden()]);

const accountOpen = ref(false);
const PAGES = ["help", "history", "usage", "team", "settings"];
const initial = computed(() => (store.me?.name ?? "?").trim().charAt(0).toUpperCase());
const onEscape = (e: KeyboardEvent) => {
  if (e.key === "Escape" && !e.defaultPrevented) accountOpen.value = false; // a menu or a field on top closes first
};
onMounted(() => addEventListener("keydown", onEscape));
onBeforeUnmount(() => removeEventListener("keydown", onEscape));

const row = (on = false) => cn("flex w-full shrink-0 items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left text-[0.84rem] leading-[1.3125rem] text-sidebar-foreground/85 hover:bg-sidebar-accent/60", on && "bg-sidebar-accent font-semibold text-sidebar-foreground hover:bg-sidebar-accent");
const icon = "size-4 shrink-0 text-muted-foreground";
const key = "font-sans text-[0.72rem] font-normal text-muted-foreground";
</script>

<template>
  <nav class="window-nav relative flex h-full min-h-0 min-w-0 flex-col bg-sidebar px-2.5 pb-2.5" :aria-label="t('activityBar.label')">
    <button type="button" class="window-nav-hide absolute right-2.5 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" :title="t('activityBar.hideColumn', { mod: modKey })" :aria-label="t('activityBar.hideColumn', { mod: modKey })" @click="toggleNav()"><PanelLeftClose class="size-4" /></button>
    <div class="window-nav-title mb-1 flex min-h-8 shrink-0 items-center px-2.5"><WorkspaceSelect /></div>
    <ul v-if="store.workspace" class="shrink-0">
      <li><button type="button" :class="row(store.view.kind === 'session' && !store.selected)" @click="askNewSession()"><Plus :class="icon" /><span class="min-w-0 flex-1 truncate">{{ t("sessionPicker.newSession") }}</span><kbd v-if="inDesktopApp" :class="key">{{ modKey }}N</kbd></button></li>
      <li><button type="button" :class="row()" @click="paletteAsked = 'sessions'"><Search :class="icon" /><span class="min-w-0 flex-1 truncate">{{ t("activityBar.search") }}</span><kbd :class="key">{{ modKey }}K</kbd></button></li>
      <li v-for="i in items" :key="i.key">
        <button
          type="button"
          draggable="true"
          :title="i.shortcut ? `${i.label} (${i.shortcut})` : undefined"
          :aria-current="isActive(i.key) ? 'page' : undefined"
          :class="cn(row(isActive(i.key)), over === i.key && 'bg-sidebar-accent')"
          @click="activate(i.key)"
          @contextmenu="itemMenu($event, i.key, i.label)"
          @dragstart="dragging = i.key"
          @dragover.prevent="over = i.key"
          @dragleave="over = ''"
          @drop.prevent="drop(i.key)"
          @dragend="dragging = over = ''"
        >
          <component :is="i.icon" :class="icon" />
          <span class="min-w-0 flex-1 truncate">{{ i.label }}</span>
          <span v-if="i.badge" class="shrink-0 text-[0.72rem] font-semibold tabular-nums text-amber-300">{{ i.badge > 99 ? "99+" : i.badge }}</span>
        </button>
      </li>
      <li><button type="button" :class="row(store.view.kind === 'workspace')" :aria-current="store.view.kind === 'workspace' ? 'page' : undefined" @click="store.showWorkspace()" @contextmenu="hiddenItems.length && openMenu($event, showHidden())"><SlidersHorizontal :class="icon" /><span class="truncate">{{ t("activityBar.workspaceSettings") }}</span></button></li>
    </ul>
    <div class="-mx-2.5 min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
      <template v-if="store.workspace">
        <h2 id="nav-sessions" class="px-2.5 pb-1 pt-4 text-[0.72rem] text-muted-foreground">{{ t("activity.sessions") }}</h2>
        <p v-if="!sessions.length" class="px-2.5 py-1.5 text-[0.8125rem] text-muted-foreground">{{ t("sessionPicker.none") }}</p>
        <ul aria-labelledby="nav-sessions">
          <li v-for="s in sessions" :key="s.session.id">
            <button
              type="button"
              :class="cn(row(s.current), s.depth && !s.current && 'text-muted-foreground')"
              :style="s.depth ? { paddingLeft: `${0.625 + s.depth * 1.125}rem` } : undefined"
              :title="`${s.session.title} · ${s.state}`"
              :aria-current="s.current ? 'page' : undefined"
              @click="store.select(s.session.id)"
              @contextmenu="openMenu($event, sessionMenu(s.session, { where: 'list' }))"
            >
              <span :class="cn('size-[7px] shrink-0 rounded-full', TONE_CLASS[s.tone].dot)" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate"><span v-if="s.depth" class="sr-only">{{ t("palette.subSession") }} </span>{{ s.session.title }}<span class="sr-only"> · {{ s.state }}</span></span>
              <span v-if="s.unread" aria-hidden="true" class="shrink-0 text-[0.72rem] font-semibold tabular-nums text-sky-400">{{ s.unread }}</span>
            </button>
          </li>
        </ul>
      </template>
    </div>
    <AttentionList column class="-mx-2.5 max-h-[40%] shrink-0 border-t border-sidebar-border px-2.5 pb-1" @picked="store.openAttention" />
    <p v-if="offline && !store.connected" role="status" class="flex shrink-0 items-center gap-2.5 px-2.5 py-1.5 text-xs text-red-400"><WifiOff class="size-4 shrink-0" />{{ t("activityBar.offline") }}</p>
    <button v-if="store.me" type="button" :class="row(PAGES.includes(store.view.kind))" :title="t('activityBar.account')" aria-haspopup="dialog" :aria-expanded="accountOpen" @click="accountOpen = !accountOpen">
      <span class="grid size-[1.375rem] shrink-0 place-items-center rounded-full bg-foreground/10 text-[0.69rem] font-semibold" aria-hidden="true">{{ initial }}</span>
      <span class="min-w-0 flex-1 truncate">{{ store.me.name }}</span>
      <Ellipsis class="size-4 shrink-0 text-muted-foreground" />
    </button>
    <template v-if="accountOpen">
      <div class="fixed inset-0 z-30" @click="accountOpen = false" />
      <div class="fixed bottom-12 left-2 z-40 max-h-[calc(100dvh-4rem)] w-72 overflow-y-auto rounded-xl border bg-popover shadow-xl" role="dialog" :aria-label="t('activityBar.account')"><AccountMenu @close="accountOpen = false" /></div>
    </template>
  </nav>
</template>
