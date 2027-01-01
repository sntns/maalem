<script setup lang="ts">
import { Download, Ellipsis, LayoutGrid, PanelLeftClose, Plus, Search, WifiOff } from "@lucide/vue";
import { refDebounced } from "@vueuse/core";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import AccountMenu from "./AccountMenu.vue";
import AttentionList from "./AttentionList.vue";
import WorkspaceSelect from "./WorkspaceSelect.vue";
import { inOverview, overviewTabs, toggleNav } from "@/lib/activity";
import { TONE_CLASS, heldBesides, railSessions, sessionSaid, sessionTone } from "@/lib/attention";
import { useClock } from "@/lib/clock";
import { openMenu } from "@/lib/contextmenu";
import { askNewSession } from "@/lib/newsession";
import { paletteAsked } from "@/lib/palette";
import { sessionMenu } from "@/lib/sessionmenu";
import { sessionLine } from "@/lib/sessionnow";
import { sessionTree } from "@/lib/sessiontree";
import { inDesktopApp, modKey } from "@/lib/titlebar";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * The one column at the left of a desktop: the workspace (its name is its menu, settings included) and the search, the Overview, the
 * sessions with what each is at and since when, and at the foot what waits on the person and the account.
 */
const store = useMaalem();
const { t } = useI18n();
// only a cut that lasts is worth a line: not the first moment of a page, nor a quick reconnection
const offline = refDebounced(computed(() => !store.connected), 1500);

const clock = useClock(20_000);
const sessions = computed(() =>
  sessionTree(railSessions(store.wsSessions, store.selectedId ?? "")).map(({ session: s, depth }) => {
    const item = store.attention.find((a) => a.sessionId === s.id);
    const unread = store.unreadTurnsOf(s);
    const said = sessionSaid(s, item);
    return {
      session: s, depth: Math.min(depth, 3), tone: sessionTone(s, item), unread,
      line: sessionLine(s, { ...(item ? { item } : {}), span: store.spanOf(s), unread, now: Math.max(clock.value, Date.now()) }),
      state: unread ? `${said}, ${t("sessionHeader.unread", { count: unread }, unread)}` : said,
      current: s.id === store.selectedId && store.view.kind === "session",
    };
  }),
);
/** What waits on the person here, which the Overview's first tab shows whole: the foot of the column only tells what waits elsewhere. */
const toDecide = computed(() => store.attention.filter((i) => i.kind !== "done").length + heldBesides(store.pendingHandoffs, store.attention).length);

/** The machine this page is on, when the hosted service says it is not there. */
const gone = computed(() => store.relay?.daemons.find((d) => d.id === store.currentDaemon && !d.online)?.name);

const accountOpen = ref(false);
const PAGES = ["help", "history", "usage", "team", "settings"];
const initial = computed(() => (store.me?.name ?? "?").trim().charAt(0).toUpperCase());
const onEscape = (e: KeyboardEvent) => {
  if (e.key === "Escape" && !e.defaultPrevented) accountOpen.value = false; // a menu or a field on top closes first
};
onMounted(() => addEventListener("keydown", onEscape));
onBeforeUnmount(() => removeEventListener("keydown", onEscape));

const row = (on = false) => cn("flex w-full shrink-0 items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left text-[0.84rem] leading-[1.3125rem] text-sidebar-foreground/85 hover:bg-sidebar-accent/60", on && "bg-sidebar-accent font-semibold text-sidebar-foreground hover:bg-sidebar-accent");
const tool = "grid size-7 shrink-0 place-items-center rounded-md text-foreground/75 hover:bg-sidebar-accent hover:text-foreground";
</script>

<template>
  <nav class="window-nav relative flex h-full min-h-0 min-w-0 flex-col bg-sidebar px-2.5 pb-2.5" :aria-label="t('activityBar.label')">
    <button type="button" class="window-nav-hide absolute right-2.5 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" :title="t('activityBar.hideColumn', { mod: modKey })" :aria-label="t('activityBar.hideColumn', { mod: modKey })" @click="toggleNav()"><PanelLeftClose class="size-4" /></button>
    <div class="window-nav-title mb-1 flex min-h-8 shrink-0 items-center gap-1 pl-2.5">
      <WorkspaceSelect />
      <button v-if="store.workspace" type="button" :class="tool" :title="`${t('activityBar.search')} (${modKey}K)`" :aria-label="t('activityBar.search')" @click="paletteAsked = 'sessions'"><Search class="size-4" /></button>
    </div>
    <button v-if="store.workspace" type="button" :class="row(inOverview(store.view))" :title="`${t('overview.title')} (${modKey}1${overviewTabs.length > 1 ? `…${Math.min(9, overviewTabs.length)}` : ''})`" :aria-current="inOverview(store.view) ? 'page' : undefined" @click="store.showOverview()">
      <LayoutGrid class="size-4 shrink-0 text-muted-foreground" />
      <span class="min-w-0 flex-1 truncate">{{ t("overview.title") }}</span>
      <span v-if="toDecide" class="shrink-0 text-[0.72rem] font-semibold tabular-nums text-amber-300">{{ t("overview.toDecide", { count: toDecide }, toDecide) }}</span>
    </button>
    <div v-if="store.workspace" class="flex shrink-0 items-center pb-0.5 pl-2.5 pt-2.5">
      <h2 id="nav-sessions" class="min-w-0 flex-1 truncate text-xs text-muted-foreground">{{ t("activity.sessions") }}</h2>
      <button v-if="store.isAdmin && store.withHistory.length" type="button" :class="cn(tool, store.view.kind === 'history' && 'bg-sidebar-accent')" :title="t('activityBar.history')" :aria-label="t('activityBar.history')" @click="store.view = { kind: 'history' }"><Download class="size-4" /></button>
      <button type="button" :class="cn(tool, store.view.kind === 'session' && !store.selected && 'bg-sidebar-accent')" :title="inDesktopApp ? `${t('sessionPicker.newSession')} (${modKey}N)` : t('sessionPicker.newSession')" :aria-label="t('sessionPicker.newSession')" @click="askNewSession()"><Plus class="size-4" /></button>
    </div>
    <div class="-mx-2.5 min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
      <template v-if="store.workspace">
        <p v-if="!sessions.length" class="px-2.5 py-1.5 text-[0.8125rem] text-muted-foreground">{{ t("sessionPicker.none") }}</p>
        <ul aria-labelledby="nav-sessions">
          <li v-for="s in sessions" :key="s.session.id">
            <button
              type="button"
              :class="cn(row(s.current), 'items-start font-normal')"
              :style="s.depth ? { paddingLeft: `${0.625 + s.depth}rem` } : undefined"
              :title="`${s.session.title} · ${s.state}`"
              :aria-current="s.current ? 'page' : undefined"
              @click="store.select(s.session.id)"
              @contextmenu="openMenu($event, sessionMenu(s.session, { where: 'list' }))"
            >
              <span :class="cn('mt-[0.44rem] size-[7px] shrink-0 rounded-full', TONE_CLASS[s.tone].dot)" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span :class="cn('block truncate', s.current && 'font-semibold')"><span v-if="s.depth" class="sr-only">{{ t("palette.subSession") }} </span>{{ s.session.title }}<span class="sr-only"> · {{ s.state }}</span></span>
                <span class="block truncate text-xs leading-[1.0625rem] text-muted-foreground" aria-hidden="true">{{ s.line }}</span>
              </span>
              <span v-if="s.unread" aria-hidden="true" class="shrink-0 text-[0.72rem] font-semibold tabular-nums text-sky-400">{{ s.unread }}</span>
            </button>
          </li>
        </ul>
      </template>
    </div>
    <AttentionList column class="-mx-2.5 max-h-[40%] shrink-0 border-t border-sidebar-border px-2.5 pb-1" @picked="store.openAttention" />
    <p v-if="offline && !store.connected" role="status" class="flex shrink-0 items-center gap-2.5 px-2.5 py-1.5 text-xs text-red-400"><WifiOff class="size-4 shrink-0" />{{ gone ? t("machineAway.column", { name: gone }) : t("activityBar.offline") }}</p>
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
