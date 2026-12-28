<script setup lang="ts">
import { dark, setTheme, type ThemeChoice } from "@/lib/theme";
import { ChevronsUpDown, GitBranch, ShieldCheck } from "@lucide/vue";
import { ChevronLeft } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch, nextTick } from "vue";

import LoginView from "@/components/LoginView.vue";
import RelayDaemons from "@/components/RelayDaemons.vue";
import PageContent from "@/components/PageContent.vue";
import WorkspaceGate from "@/components/WorkspaceGate.vue";
import { gated } from "@/lib/gate";
import RenameField from "@/components/RenameField.vue";
import SessionSidebar from "@/components/SessionSidebar.vue";
import SessionLinks from "@/components/SessionLinks.vue";
import SessionMessages from "@/components/SessionMessages.vue";
import StateBadge from "@/components/StateBadge.vue";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import ContextMenu from "@/components/ContextMenu.vue";
import { Toaster } from "@/components/ui/sonner";
import EditorNode from "@/components/EditorNode.vue";
import ActivityBar from "@/components/ActivityBar.vue";
import StatusBar from "@/components/StatusBar.vue";
import MobileNav from "@/components/MobileNav.vue";
import MobileSession from "@/components/MobileSession.vue";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { useAppBackLayers } from "@/lib/backlayers";
import { lightbox } from "@/lib/lightbox";
import { activate, visibleItems } from "@/lib/activity";
import { panelFits, sidebarOpen } from "@/lib/layout";
import { showSessions, watchAgentOptions } from "@/lib/newsession";
import { watchPreviewEntries } from "@/lib/preview";
import { sessionActions } from "@/lib/sessionactions";
import { wizardDismissed, wizardOpen } from "@/lib/onboarding";
import { useEditor } from "@/stores/editor";
import { setLocale } from "@/i18n";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

const store = useMaalem();
watchPreviewEntries();
watchAgentOptions();
const { t } = useI18n();
const reloadPage = () => location.reload();
// the interface language follows the user setting (`auto` = the browser's)
watch(() => store.setting<string>("ui.language"), (l) => setLocale(l), { immediate: true });
const editor = useEditor();
useAppBackLayers();
const closeLightbox = (e: KeyboardEvent) => e.key === "Escape" && (lightbox.value = null);
window.addEventListener("keydown", closeLightbox);
watch(
  () => store.notificationOpened,
  (n) => {
    if (!n) return;
    editor.openPanel("transcript"); // where the question and its answers are
    store.openAttention(n.session);
  },
);

// the side panel: docked or hidden, from its icon in the activity bar or Ctrl/⌘ B
const side = ref<{ collapse: () => void; expand: () => void }>();
// An admin who arrives with no workspace gets the wizard (agent, workspace, repository); it stays up through its steps.
watch(
  () => store.auth === "ready" && store.connected && store.workspacesLoaded && store.isAdmin && !store.workspaces.length && !wizardDismissed.value,
  (yes) => { if (yes) wizardOpen.value = true; },
  { immediate: true },
);
const startOpen = sidebarOpen.value; // a bar left hidden starts hidden
const panelShown = computed(() => sidebarOpen.value && panelFits(store.view.kind));
function syncPanel() {
  // already in that state when the panel itself was dragged shut or open
  try {
    if (panelShown.value) side.value?.expand();
    else side.value?.collapse();
  } catch {
    /* nothing to do */
  }
}
watch(panelShown, syncPanel);
watch(side, (p) => p && void nextTick(syncPanel)); // drawn again (a phone's width and back, another daemon): it starts from its first size
const onKey = (e: KeyboardEvent) => {
  // ⌘/Ctrl + 1…9: the n-th icon of the activity bar
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) {
    const item = visibleItems.value[Number(e.key) - 1];
    if (item) {
      e.preventDefault();
      activate(item.key);
    }
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === ",") {
    e.preventDefault();
    store.showSettings();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
    e.preventDefault();
    if (panelFits(store.view.kind)) sidebarOpen.value = !sidebarOpen.value; // the other pages have no side panel
  }
};
watch(() => store.setting<ThemeChoice>("ui.theme"), (choice) => choice && setTheme(choice), { immediate: true });
// Settings that change how the page looks: zoom (rem scale, like VS Code's zoom level) and the code font.
watch(
  () => [store.setting<number>("ui.zoom"), store.setting<string>("ui.codeFontFamily")] as const,
  ([zoom, family]) => {
    const root = document.documentElement;
    root.style.fontSize = zoom && zoom !== 100 ? `${zoom}%` : "";
    if (family) root.style.setProperty("--font-mono", `${JSON.stringify(family)}, "Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace`);
    else root.style.removeProperty("--font-mono");
  },
  { immediate: true },
);
onMounted(() => {
  store.init();
  addEventListener("keydown", onKey);
});
onBeforeUnmount(() => removeEventListener("keydown", onKey));
</script>

<template>
  <!-- what scrolls does so inside: nothing may make the page itself scroll (`clip`, unlike `hidden`, cannot be scrolled by code either) -->
  <div class="relative h-[var(--app-height,100dvh)] overflow-clip bg-background text-foreground">
    <div class="window-drag" /><!-- first, so that what one can click is taken out of it -->
    <Toaster position="top-right" :theme="dark ? 'dark' : 'light'" />
    <div v-if="store.incompatible" role="alert" class="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 bg-amber-500 px-3 py-2 text-sm text-black">
      <span>{{ t("app.incompatible", { server: store.incompatible.server, client: store.incompatible.client }) }}</span>
      <Button size="sm" variant="secondary" @click="reloadPage">{{ t("app.reload") }}</Button>
    </div>
    <ContextMenu />
    <div v-if="store.auth === 'checking'" class="grid h-full place-items-center text-sm text-muted-foreground">{{ store.unreachable ? t("app.unreachable") : "…" }}</div>
    <RelayDaemons v-else-if="store.auth === 'daemons'" />
    <LoginView v-else-if="store.auth === 'anonymous'" />
    <!-- phone: one thing at a time, a bottom bar for the lists -->
    <div v-else-if="isMobile" class="window-below flex h-full min-h-0 min-w-0 flex-col">
      <template v-if="store.view.kind === 'session'">
        <template v-if="gated(store)">
          <WorkspaceGate class="min-h-0 flex-1" />
          <MobileNav />
        </template>
        <MobileSession v-else-if="mobileDetail" class="min-h-0 flex-1" />
        <template v-else>
          <div class="flex min-h-0 flex-1"><SessionSidebar /></div>
          <MobileNav />
        </template>
      </template>
      <template v-else>
        <header class="flex shrink-0 items-center border-b px-1 py-1">
          <button type="button" class="flex min-h-10 items-center gap-1 rounded-md pr-3 text-sm text-muted-foreground active:bg-accent" @click="(store.view = { kind: 'session' }), (mobileDetail = false)"><ChevronLeft class="size-6" />{{ t("app.back") }}</button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto"><PageContent /></div>
      </template>
    </div>
    <div v-else class="flex h-full min-w-0 flex-col">
    <div class="flex min-h-0 min-w-0 flex-1">
    <ActivityBar />
    <ResizablePanelGroup direction="horizontal" class="min-w-0 flex-1">
      <ResizablePanel ref="side" class="window-start" collapsible :collapsed-size="0" :default-size="startOpen ? 24 : 0" :min-size="16" :max-size="40" @collapse="panelShown && (sidebarOpen = false)" @expand="sidebarOpen = true"><SessionSidebar /></ResizablePanel>
      <ResizableHandle :with-handle="panelShown" :disabled="!panelShown" :class="!panelShown && 'invisible w-0'" />
      <ResizablePanel :default-size="76" :class="panelShown ? 'window-main' : 'window-start'">
        <PageContent v-if="store.view.kind !== 'session'" />
        <WorkspaceGate v-else-if="gated(store)" />
        <main v-else class="flex h-full min-h-0 flex-col">
          <header v-if="store.selected" class="window-bar flex min-w-0 items-center gap-2 border-b px-3 py-1 text-xs">
            <RenameField v-if="store.renaming === store.selected.id" :key="store.selected.id" />
            <span v-else data-no-drag class="min-w-0 truncate text-sm font-semibold" :title="t('app.renameTitle', { title: store.selected.title })" @dblclick="store.renaming = store.selected.id">{{ store.selected.title }}</span>
            <!-- the list is the side panel: hidden, this brings it back -->
            <Button v-if="!panelShown" size="sm" variant="ghost" class="size-6 shrink-0 p-0" :title="t('activityBar.changeSessionShort')" :aria-label="t('activityBar.changeSessionShort')" @click="showSessions"><ChevronsUpDown class="size-3.5" /></Button>
            <span v-if="store.selected.createdBy && store.selected.createdBy !== store.me?.id" class="hidden truncate text-muted-foreground xl:inline">{{ t("app.by", { name: store.userName(store.selected.createdBy) }) }}</span>
            <!-- everything on the right gives way before it can overlap the title -->
            <div class="ml-auto flex min-w-0 items-center justify-end gap-2 overflow-hidden">
              <StateBadge :state="store.selected.state" class="shrink-0" />
              <span class="flex min-w-0 items-center gap-1 font-mono" :title="store.selected.cwd">
                <GitBranch class="size-3 shrink-0" /><span class="truncate">{{ store.selected.mounts[0]?.branch }}</span>
                <span v-if="store.selected.mounts.length > 1" class="hidden truncate 2xl:inline"> · {{ store.selected.mounts.map((m) => m.name).join(" + ") }}</span>
              </span>
              <span v-if="store.meta.confinement?.mode === 'files'" class="flex shrink-0 items-center gap-1 text-emerald-500" :title="t('app.confinedTitle', { writable: store.meta.confinement.writable?.join(', ') ?? '', denyRead: store.meta.confinement.denyRead?.join(', ') ?? '' })"><ShieldCheck class="size-3.5" />{{ t("app.confined") }}</span>
              <Button v-for="a in sessionActions(store, store.selected)" :key="a.key" size="sm" :variant="a.strong ? 'outline' : 'ghost'" :class="a.strong ? 'h-6 shrink-0' : 'h-6 shrink-0 px-2'" :title="a.title" :aria-pressed="a.pressed" @click="a.run()"><component :is="a.icon" class="size-3.5" /> {{ a.label }}<span v-if="a.count" class="tabular-nums">· {{ a.count }}</span></Button>
            </div>
          </header>
          <div v-else class="window-empty" /><!-- no title to show: the bar goes on, and keeps the window's buttons off the tabs -->
          <SessionLinks />
          <SessionMessages />
          <div class="min-h-0 flex-1"><EditorNode :node="editor.state.root" /></div>
        </main>
      </ResizablePanel>
    </ResizablePanelGroup>
    </div>
    <StatusBar v-if="store.isRemote" />
    </div>
    <!-- a picture shown large: scroll to look around, click to close -->
    <div v-if="lightbox" class="fixed inset-0 z-[60] overflow-auto bg-black/90 p-2" role="dialog" :aria-label="t('artifacts.image')" @click="lightbox = null">
      <img :src="lightbox" alt="" class="m-auto max-w-none md:max-w-full" />
    </div>
  </div>
</template>
