<script setup lang="ts">
import { ChevronLeft } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch, nextTick } from "vue";

import LoginView from "@/components/LoginView.vue";
import RelayDaemons from "@/components/RelayDaemons.vue";
import SettingsView from "@/components/SettingsView.vue";
import WorkspaceView from "@/components/WorkspaceView.vue";
import GettingStarted from "@/components/GettingStarted.vue";
import PageShell from "@/components/PageShell.vue";
import Onboarding from "@/components/Onboarding.vue";
import WorkspaceWelcome from "@/components/WorkspaceWelcome.vue";
import SessionSidebar from "@/components/SessionSidebar.vue";
import UsageView from "@/components/UsageView.vue";
import RaceView from "@/components/RaceView.vue";
import AuditView from "@/components/AuditView.vue";
import ExternalSession from "@/components/ExternalSession.vue";
import AgentHistory from "@/components/AgentHistory.vue";
import SessionLinks from "@/components/SessionLinks.vue";
import SessionMessages from "@/components/SessionMessages.vue";
import TaskView from "@/components/TaskView.vue";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import ContextMenu from "@/components/ContextMenu.vue";
import { Toaster } from "@/components/ui/sonner";
import SessionHeader from "@/components/SessionHeader.vue";
import SessionPane from "@/components/SessionPane.vue";
import SessionPalette from "@/components/SessionPalette.vue";
import SessionPanel from "@/components/SessionPanel.vue";
import Loading from "@/components/Loading.vue";
import ActivityBar from "@/components/ActivityBar.vue";
import StatusBar from "@/components/StatusBar.vue";
import MobileNav from "@/components/MobileNav.vue";
import MobileSession from "@/components/MobileSession.vue";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { lightbox } from "@/lib/lightbox";
import { activityItems } from "@/extensions/host";
import { activate, showSidePanel, sidePanelShown, visibleItems } from "@/lib/activity";
import { columnWidth, escapeRestoresPane, panelFits, sidebarOpen } from "@/lib/layout";
import { watchPreviewEntries } from "@/lib/preview";
import { watchTurnReview } from "@/lib/turnreview";
import { askNewSession } from "@/lib/newsession";
import { inDesktopApp, isMac } from "@/lib/titlebar";
import { wizardDismissed, wizardOpen } from "@/lib/onboarding";
import { useEditor } from "@/stores/editor";
import { setLocale } from "@/i18n";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

const store = useMaalem();
watchPreviewEntries();
watchTurnReview();
const { t } = useI18n();
const reloadPage = () => location.reload();
// the interface language follows the user setting (`auto` = the browser's)
watch(() => store.setting<string>("ui.language"), (l) => setLocale(l), { immediate: true });
const editor = useEditor();
const closeLightbox = (e: KeyboardEvent) => e.key === "Escape" && (lightbox.value = null);
window.addEventListener("keydown", closeLightbox);
watch(
  () => store.notificationOpened,
  (n) => {
    if (!n) return;
    editor.showTranscript(); // where the question and its answers are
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
const panelShown = computed(() => sidePanelShown()); // a maximized pane folds it without forgetting it was docked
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
// the pane at the right of the Transcript: its width is the person's (only what they drag is remembered), shut when it has nothing to show
const paneWidth = columnWidth("pane", 560);
// only a width the person settles on is remembered: the one at the end of a drag, unless that drag folded the Transcript (maximized)
let lastPanePx = 0;
// the splitter also folds and sizes panels on its own (before the page is measured): only a drag of the handle is the person's
const handleDragging = ref(false);
function paneDrag(on: boolean) {
  const ended = handleDragging.value && !on;
  handleDragging.value = on;
  if (ended && lastPanePx && !editor.view.maximized) paneWidth.value = Math.round(lastPanePx);
}
// a drag always ends with the pointer going up, even when the splitter does not say so (or the handle was redrawn meanwhile)
const dragOver = () => setTimeout(() => paneDrag(false));
const pane = ref<{ collapse: () => void; expand: () => void; resize: (size: number) => void; isCollapsed: boolean }>();
const paneShown = computed(() => !!store.selected && editor.view.open);
function syncPane() {
  try {
    if (!paneShown.value) pane.value?.collapse();
    else if (pane.value?.isCollapsed !== false) pane.value?.resize(paneWidth.value); // back at the width the person gave it
  } catch {
    /* nothing to do */
  }
}
watch(paneShown, syncPane);
watch(pane, (p) => p && void nextTick(syncPane));
// the person's width, or less when the window leaves the Transcript less than its minimum (a quarter of the row)
const TRANSCRIPT_MIN = 0.25;
function paneRoom() {
  const row = document.getElementById("pane")?.parentElement?.getBoundingClientRect().width ?? 0;
  return row ? Math.max(320, Math.min(paneWidth.value, Math.floor(row * (1 - TRANSCRIPT_MIN)) - 2)) : paneWidth.value;
}
// maximized, the pane takes the Transcript's place (and the side panel's, see panelShown); dragging the Transcript shut does the same
const transcript = ref<{ collapse: () => void; expand: () => void }>();
function syncMaximized() {
  try {
    if (editor.view.maximized) transcript.value?.collapse();
    else {
      // the pane first: a Transcript folded by a drag has no size to go back to, the room the pane gives back is it
      pane.value?.resize(paneRoom());
      transcript.value?.expand();
    }
  } catch {
    /* nothing to do */
  }
}
watch(() => editor.view.maximized, syncMaximized);
watch(transcript, (p) => p && void nextTick(syncMaximized));
// Escape gives the Transcript back, unless it is for a field or for something on top (an open menu stops it before it gets here)
function onEscape(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  const inField = !!(e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true']");
  const overlay = !!lightbox.value || !!document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']");
  if (escapeRestoresPane({ maximized: editor.view.maximized, inField, overlay })) editor.setMaximized(false);
}
// a narrower window squeezes the pane; a wider one gives it back the width the person chose
// (after the splitter has laid itself out for the new width, which it does on its own resize observer)
let regainTimer: ReturnType<typeof setTimeout> | undefined;
const regainPaneWidth = () => {
  clearTimeout(regainTimer);
  regainTimer = setTimeout(() => {
    if (!paneShown.value) return;
    if (editor.view.maximized) return;
    pane.value?.resize(paneRoom());
    transcript.value?.expand(); // a narrow window may have folded it
  }, 150);
};
const extView = computed(() => (store.view.kind === "ext" ? activityItems.value.find((i) => i.key === (store.view as { key: string }).key && i.view) : undefined));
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
  // ⌘/Ctrl + N: a new session; only in the desktop app, a browser keeps it for a new window
  if (inDesktopApp && (isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey && !e.altKey && !e.repeat && e.key.toLowerCase() === "n") {
    e.preventDefault();
    askNewSession();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
    e.preventDefault();
    if (!panelFits(store.view.kind)) return; // the other pages have no side panel
    if (editor.view.maximized) showSidePanel(); // it was only folded for the pane
    else sidebarOpen.value = !sidebarOpen.value;
  }
};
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
  addEventListener("resize", regainPaneWidth);
  document.addEventListener("keydown", onEscape, true);
  addEventListener("pointerup", dragOver);
});
onBeforeUnmount(() => {
  removeEventListener("keydown", onKey);
  removeEventListener("resize", regainPaneWidth);
  document.removeEventListener("keydown", onEscape, true);
  removeEventListener("pointerup", dragOver);
});
</script>

<template>
  <div class="h-[var(--app-height,100dvh)] bg-background text-foreground">
    <div class="window-drag" /><!-- first, so that what one can click is taken out of it -->
    <Toaster position="top-right" />
    <div v-if="store.incompatible" role="alert" class="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 bg-amber-500 px-3 py-2 text-sm text-black">
      <span>{{ t("app.incompatible", { server: store.incompatible.server, client: store.incompatible.client }) }}</span>
      <Button size="sm" variant="secondary" @click="reloadPage">{{ t("app.reload") }}</Button>
    </div>
    <ContextMenu />
    <SessionPalette v-if="store.workspace" />
    <div v-if="store.auth === 'checking'" class="grid h-full place-items-center text-sm text-muted-foreground">{{ store.unreachable ? t("app.unreachable") : "…" }}</div>
    <RelayDaemons v-else-if="store.auth === 'daemons'" />
    <LoginView v-else-if="store.auth === 'anonymous'" />
    <!-- phone: one thing at a time, a bottom bar for the lists -->
    <div v-else-if="isMobile" class="window-below flex h-full min-h-0 min-w-0 flex-col">
      <Onboarding v-if="wizardOpen" class="min-h-0 flex-1" />
      <template v-else-if="store.view.kind === 'session'">
        <MobileSession v-if="mobileDetail" class="min-h-0 flex-1" />
        <template v-else>
          <div class="flex min-h-0 flex-1"><SessionSidebar /></div>
          <MobileNav />
        </template>
      </template>
      <template v-else>
        <header class="flex shrink-0 items-center border-b px-1 py-1">
          <button type="button" class="flex min-h-10 items-center gap-1 rounded-md pr-3 text-sm text-muted-foreground active:bg-accent" @click="(store.view = { kind: 'session' }), (mobileDetail = false)"><ChevronLeft class="size-6" />{{ t("app.back") }}</button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <component :is="extView.view" v-if="extView" :key="extView.key" :api="extView.api" />
          <SettingsView v-else-if="store.view.kind === 'settings'" />
          <WorkspaceView v-else-if="store.view.kind === 'workspace'" />
          <PageShell v-else-if="store.view.kind === 'help'" :title="t('gettingStarted.title')"><GettingStarted /></PageShell>
          <AgentHistory v-else-if="store.view.kind === 'history'" />
          <ExternalSession v-else-if="store.view.kind === 'external'" :agent="store.view.agent" :id="store.view.id" :resume="store.view.resume" />
          <TaskView v-else-if="store.view.kind === 'task'" />
          <UsageView v-else-if="store.view.kind === 'usage'" />
          <RaceView v-else-if="store.view.kind === 'race'" />
          <AuditView v-else-if="store.view.kind === 'audit'" />
        </div>
      </template>
    </div>
    <div v-else class="flex h-full min-w-0 flex-col">
    <div class="flex min-h-0 min-w-0 flex-1">
    <ActivityBar />
    <ResizablePanelGroup direction="horizontal" class="min-w-0 flex-1">
      <ResizablePanel ref="side" class="window-start" collapsible :collapsed-size="0" :default-size="startOpen ? 24 : 0" :min-size="16" :max-size="40" @collapse="panelShown && (sidebarOpen = false)" @expand="sidebarOpen = true"><SessionSidebar /></ResizablePanel>
      <ResizableHandle :with-handle="panelShown" :disabled="!panelShown" :class="!panelShown && 'invisible w-0'" />
      <ResizablePanel :default-size="76" :class="panelShown ? 'window-main' : 'window-start'">
        <component :is="extView.view" v-if="extView" :key="extView.key" :api="extView.api" />
        <SettingsView v-else-if="store.view.kind === 'settings'" />
        <Loading v-else-if="!store.workspacesLoaded" class="h-full" :label="t('transcriptView.loading')" />
        <div v-else-if="wizardOpen || !store.workspaces.length" class="flex h-full flex-col">
          <div class="window-empty" />
          <div class="min-h-0 flex-1"><Onboarding v-if="wizardOpen" /><WorkspaceWelcome v-else /></div>
        </div>
        <PageShell v-else-if="store.view.kind === 'help'" :title="t('gettingStarted.title')"><GettingStarted /></PageShell>
        <AgentHistory v-else-if="store.view.kind === 'history'" class="h-full overflow-y-auto" />
        <ExternalSession v-else-if="store.view.kind === 'external'" :agent="store.view.agent" :id="store.view.id" :resume="store.view.resume" />
        <WorkspaceView v-else-if="store.view.kind === 'workspace'" />
        <TaskView v-else-if="store.view.kind === 'task'" />
        <UsageView v-else-if="store.view.kind === 'usage'" />
        <RaceView v-else-if="store.view.kind === 'race'" />
        <AuditView v-else-if="store.view.kind === 'audit'" />
        <main v-else class="flex h-full min-h-0 flex-col">
          <SessionHeader v-if="store.selected" />
          <div v-else class="window-empty" /><!-- no title to show: the bar goes on, and keeps the window's buttons off the tabs -->
          <SessionLinks />
          <SessionMessages />
          <ResizablePanelGroup direction="horizontal" class="min-h-0 flex-1">
            <ResizablePanel id="transcript" ref="transcript" :order="1" :min-size="TRANSCRIPT_MIN * 100" collapsible :collapsed-size="0" class="flex min-w-0 flex-col" @collapse="!editor.view.maximized && (handleDragging ? editor.setMaximized(true) : regainPaneWidth())" @expand="handleDragging && editor.view.maximized && editor.setMaximized(false)"><SessionPanel panel="transcript" /></ResizablePanel>
            <ResizableHandle id="pane-handle" :with-handle="paneShown && !editor.view.maximized" :disabled="!paneShown || editor.view.maximized" :class="paneShown && !editor.view.maximized ? 'hover:bg-primary/60' : 'invisible w-0'" @dragging="paneDrag" />
            <ResizablePanel id="pane" ref="pane" :order="2" size-unit="px" collapsible :collapsed-size="0" :default-size="paneShown ? paneWidth : 0" :min-size="320" :max-size="100000" class="flex min-w-0 flex-col" @resize="(px: number) => (lastPanePx = px)" @collapse="paneShown && editor.closePane()"><SessionPane /></ResizablePanel>
          </ResizablePanelGroup>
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
