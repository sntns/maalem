<script setup lang="ts">
import { Download, Ellipsis, LayoutGrid, PanelLeftClose, Plus, Search } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import AccountMenu from "./AccountMenu.vue";
import AttentionList from "./AttentionList.vue";
import SessionLines from "./SessionLines.vue";
import WorkspaceSelect from "./WorkspaceSelect.vue";
import { inOverview, overviewTabs, toggleNav } from "@/lib/activity";
import { decisions } from "@/lib/attention";
import { askNewSession } from "@/lib/newsession";
import { paletteAsked } from "@/lib/palette";
import { inDesktopApp, modKey } from "@/lib/titlebar";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * The one column at the left of a desktop: the workspace (its name is its menu, settings included) and the search, the Overview, the
 * sessions with what each is at and since when, and at the foot what waits on the person and the account.
 */
const store = useMaalem();
const { t } = useI18n();

/** What waits on the person here, which the Overview's first tab shows whole: the foot of the column only tells what waits elsewhere. */
const toDecide = computed(() => decisions(store.pendingHandoffs, store.attention));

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
        <SessionLines labelledby="nav-sessions" @pick="store.select" />
      </template>
    </div>
    <AttentionList class="-mx-2.5 max-h-[40%] shrink-0 border-t border-sidebar-border px-2.5 pb-1" />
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
