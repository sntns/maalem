import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import { isMobile, mobileDetail } from "@/lib/mobile";
import * as L from "@/lib/editorlayout";
import { useMaalem } from "@/stores/maalem";

/** The session pane of this window (Review, the Aperçu, files beside the Transcript), remembered per workspace. */
export const useEditor = defineStore("editor", () => {
  const maalem = useMaalem();
  const state = ref<L.PaneState>(L.defaultPane());
  const keyOf = (ws: string | undefined) => `maalem.layout.${ws ?? "none"}`;

  // each workspace has its own pane; layouts stored before the pane are migrated by `restorePane`
  watch(
    () => maalem.workspace?.id,
    (ws) => {
      const saved = localStorage.getItem(keyOf(ws));
      state.value = saved ? L.restorePane(JSON.parse(saved)) : L.defaultPane();
      if (isMobile.value) L.closePane(state.value); // a phone opens a session on its Transcript, whatever a desktop left open
    },
    { immediate: true },
  );
  watch(
    state,
    (s) => {
      const ws = maalem.workspace?.id;
      if (ws) localStorage.setItem(keyOf(ws), JSON.stringify(s));
    },
    { deep: true },
  );

  /** What the pane draws for the selected session (never open with nothing to show). */
  const view = computed(() => L.paneView(state.value, maalem.selectedId));
  /** The tab on screen in the pane, if the pane is. */
  const shownTab = computed(() => (view.value.open ? view.value.tabs.find((t) => t.id === view.value.active) : undefined));

  /** Any open from the outside brings the session page back in front of the other pages (team, task…). */
  const front = () => (maalem.view = { kind: "session" });
  const open = (spec: L.PaneSpec) => {
    front();
    return L.openInPane(state.value, spec);
  };
  /** The Transcript is the page itself: showing it only takes away what covers it (a phone shows one thing at a time). */
  const showTranscript = () => {
    front();
    if (isMobile.value) L.closePane(state.value);
    else L.setMaximized(state.value, false);
  };
  const openPanel = (panel: L.Panel) => (panel === "transcript" ? showTranscript() : open({ kind: "panel", panel }));
  /** A line to bring into view in a file tab (from a search hit). `n` makes asking twice for the same line work. */
  const reveal = ref<{ scope: "repo" | "session"; owner: string; path: string; line: number; n: number } | null>(null);
  let revealCount = 0;
  /** Opened for itself this time, not for a line found in it. */
  const forget = (scope: "repo" | "session", owner: string, path: string) => {
    const r = reveal.value;
    if (r?.scope === scope && r.owner === owner && r.path === path) reveal.value = null;
  };
  const openRepoFile = (repoId: string, path: string, line?: number) => {
    mobileDetail.value = true; // a phone shows the list or the file, not both
    open({ kind: "file", scope: "repo", owner: repoId, path });
    if (line) reveal.value = { scope: "repo", owner: repoId, path, line, n: ++revealCount };
    else forget("repo", repoId, path);
  };
  /** A document to show as it reads rather than its changes: opened from the list of documents. */
  const reading = ref<{ owner: string; path: string } | null>(null);
  const openDocument = (sessionId: string, path: string) => {
    openSessionFile(sessionId, path);
    reading.value = { owner: sessionId, path };
  };
  const openSessionFile = (sessionId: string, path: string, line?: number) => {
    mobileDetail.value = true;
    reading.value = null;
    open({ kind: "file", scope: "session", owner: sessionId, path });
    if (line) reveal.value = { scope: "session", owner: sessionId, path, line, n: ++revealCount };
    else forget("session", sessionId, path);
  };

  return {
    state,
    view,
    shownTab,
    open,
    openPanel,
    showTranscript,
    reveal,
    openRepoFile,
    openSessionFile,
    reading,
    openDocument,
    activate: (t: string) => L.activatePaneTab(state.value, t),
    close: (t: string) => L.closePaneTab(state.value, t, maalem.selectedId),
    closeOthers: (t: string) => L.closeOtherPaneTabs(state.value, t, maalem.selectedId),
    closePane: () => L.closePane(state.value),
    setMaximized: (on: boolean) => L.setMaximized(state.value, on),
    toggleReview: () => {
      front();
      // opening it: on the first turn not read yet (see openTurn)
      if (!(state.value.open && state.value.active === L.REVIEW)) maalem.setReviewScope({ ...maalem.defaultReviewTarget });
      L.toggleReview(state.value);
    },
  };
});
