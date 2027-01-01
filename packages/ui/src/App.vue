<script setup lang="ts">
import { dark, setTheme, type ThemeChoice } from "@/lib/theme";
import { ChevronLeft } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch, nextTick } from "vue";

import LoginView from "@/components/LoginView.vue";
import RelayDaemons from "@/components/RelayDaemons.vue";
import PageContent from "@/components/PageContent.vue";
import WorkspaceGate from "@/components/WorkspaceGate.vue";
import { gated } from "@/lib/gate";
import SessionSidebar from "@/components/SessionSidebar.vue";
import SessionLinks from "@/components/SessionLinks.vue";
import SessionMessages from "@/components/SessionMessages.vue";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import ContextMenu from "@/components/ContextMenu.vue";
import { Toaster } from "@/components/ui/sonner";
import SessionHeader from "@/components/SessionHeader.vue";
import SessionPane from "@/components/SessionPane.vue";
import SessionTabs from "@/components/SessionTabs.vue";
import SessionPalette from "@/components/SessionPalette.vue";
import SessionPanel from "@/components/SessionPanel.vue";
import NavColumn from "@/components/NavColumn.vue";
import ShowColumn from "@/components/ShowColumn.vue";
import MobileNav from "@/components/MobileNav.vue";
import MobileSession from "@/components/MobileSession.vue";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { useAppBackLayers } from "@/lib/backlayers";
import LinkNotice from "@/components/LinkNotice.vue";
import { composerShown } from "@/lib/linkplace";
import { covered, lightbox } from "@/lib/lightbox";
import { activate, navShown, overviewTabs, toggleNav } from "@/lib/activity";
import { columnWidth, escapeRestoresPane } from "@/lib/layout";
import { watchAgentOptions } from "@/lib/newsession";
import { watchCi } from "@/lib/ciwatch";
import { watchPreviewEntries } from "@/lib/preview";
import { watchTurnReview } from "@/lib/turnreview";
import { askNewSession } from "@/lib/newsession";
import { hosting, shown, windowHooks } from "@/lib/frames";
import { askNewWindow, NEW_WINDOW_EVENT } from "@/lib/newwindow";
import { inDesktopApp, isMac } from "@/lib/titlebar";
import { wizardDismissed, wizardOpen } from "@/lib/onboarding";
import { useEditor } from "@/stores/editor";
import { setLocale } from "@/i18n";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

const store = useMaalem();
watchPreviewEntries();
watchCi();
watchAgentOptions();
watchTurnReview();
const { t } = useI18n();
const reloadPage = () => location.reload();
// the interface language follows the user setting (`auto` = the browser's)
// not before the daemon gave the settings: the default would replace the language kept for the pages before sign-in
watch(() => (store.settingSchema.length && store.connected ? store.setting<string>("ui.language") : undefined), (l) => l !== undefined && setLocale(l), { immediate: true });
const editor = useEditor();
useAppBackLayers();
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

// the left column: its width is the person's (only what they drag is remembered), hidden and shown again by its buttons or Ctrl/⌘ B
const navWidth = columnWidth("nav", 252);
const navStart = ref(navWidth.value); // what it is drawn with: not followed while it is dragged
const navDragging = ref(false);
const column = computed(() => navShown());
watch(column, () => (navStart.value = navWidth.value), { flush: "pre" });
// An admin who arrives with no workspace gets the wizard (agent, workspace, repository); it stays up through its steps.
watch(
  () => store.auth === "ready" && store.connected && store.workspacesLoaded && store.isAdmin && !store.workspaces.length && !wizardDismissed.value,
  (yes) => { if (yes) wizardOpen.value = true; },
  { immediate: true },
);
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
// maximized, the pane takes the Transcript's place (and the left column's, see `navShown`); dragging the Transcript shut does the same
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
  if (escapeRestoresPane({ maximized: editor.view.maximized, inField, overlay: covered() })) editor.setMaximized(false);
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
const onKey = (e: KeyboardEvent) => {
  // ⌘/Ctrl + 1…9: the n-th tab of the Overview (the agents, the extensions' pages, messages, tasks)
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) {
    const item = overviewTabs.value[Number(e.key) - 1];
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
    toggleNav();
  }
};
const onNewWindow = (e: Event) => {
  e.preventDefault();
  if (shown.value) windowHooks.ask();
  else hosting?.newWindow(); // another daemon's page is over this one: its workspaces are the ones to offer
};
windowHooks.ask = () => void askNewWindow(store, store.openWorkspaceWindow);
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
  addEventListener(NEW_WINDOW_EVENT, onNewWindow);
  addEventListener("resize", regainPaneWidth);
  document.addEventListener("keydown", onEscape, true);
  addEventListener("pointerup", dragOver);
});
onBeforeUnmount(() => {
  removeEventListener("keydown", onKey);
  removeEventListener(NEW_WINDOW_EVENT, onNewWindow);
  removeEventListener("resize", regainPaneWidth);
  document.removeEventListener("keydown", onEscape, true);
  removeEventListener("pointerup", dragOver);
});
/** The "back" bar of a phone's page: from a repository's file to the tree, from a run of the CI to the list, else to the sessions. */
function leavePage() {
  if (store.view.kind === "repos" && store.view.path) return void (store.view = { kind: "repos" });
  if (store.view.kind === "ci" && store.view.repo) return void (store.view = { kind: "ci" });
  store.view = { kind: "session" };
  mobileDetail.value = false;
}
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
    <SessionPalette v-if="store.workspace" />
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
      <!-- the Overview and the Workspace page are places of the bottom bar, like the lists: no "back" bar, the bar stays -->
      <template v-else-if="(store.view.kind === 'workspace' || store.view.kind === 'overview') && !gated(store)">
        <div class="min-h-0 flex-1"><PageContent /></div>
        <MobileNav />
      </template>
      <template v-else>
        <header class="flex shrink-0 items-center border-b px-1 py-1">
          <button type="button" class="flex min-h-10 items-center gap-1 rounded-md pr-3 text-sm text-muted-foreground active:bg-accent" @click="leavePage"><ChevronLeft class="size-6" />{{ t("app.back") }}</button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto"><PageContent /></div>
      </template>
    </div>
    <div v-else class="flex h-full min-w-0 flex-col">
    <div class="flex min-h-0 min-w-0 flex-1">
    <ResizablePanelGroup direction="horizontal" class="min-w-0 flex-1">
      <template v-if="column">
        <ResizablePanel id="nav" :order="1" size-unit="px" :default-size="navStart" :min-size="200" :max-size="420" @resize="(px: number) => navDragging && px && (navWidth = Math.round(px))"><NavColumn /></ResizablePanel>
        <ResizableHandle id="nav-handle" class="hover:bg-primary/60" @dragging="(on: boolean) => (navDragging = on)" />
      </template>
      <ResizablePanel id="main" :order="2" :min-size="45" :class="column ? 'window-main' : 'window-start relative'">
        <!-- the column is hidden: the way back to it, at the start of whatever page is shown (style.css keeps the place) -->
        <ShowColumn v-if="!column" />
        <PageContent v-if="store.view.kind !== 'session'" />
        <WorkspaceGate v-else-if="gated(store)" />
        <main v-else class="flex h-full min-h-0 flex-col">
          <template v-if="store.selected"><SessionHeader /><SessionTabs /></template>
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
    </div>
    <!-- a page without a message field (see lib/linkplace.ts); before the first workspaces, WorkspaceGate says it -->
    <LinkNotice v-if="store.auth === 'ready' && !composerShown && (store.workspacesLoaded || store.view.kind === 'settings')" class="pointer-events-none fixed bottom-20 left-1/2 z-40 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full border bg-popover px-3.5 py-1.5 shadow-lg md:bottom-5" />
    <!-- a picture shown large: scroll to look around, click to close -->
    <div v-if="lightbox" class="fixed inset-0 z-[60] overflow-auto bg-black/90 p-2" role="dialog" :aria-label="t('artifacts.image')" @click="lightbox = null">
      <img :src="lightbox" alt="" class="m-auto max-w-none md:max-w-full" />
    </div>
  </div>
</template>
