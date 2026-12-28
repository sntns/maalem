import type { PreviewState } from "@maalem/protocol";
import { computed, ref, watch } from "vue";
import { toast } from "vue-sonner";
import { t } from "@/i18n";
import { previewTabs } from "@/extensions/host";
import { imageCalls, viewableFiles } from "@/lib/artifacts";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { CHOSEN_KEY, keepChosen, offeredPreview, readChosen, usefulPreviewKeys } from "@/lib/previewpanels";
import { enabledPreviewKeys } from "@/lib/previewtabs";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** The sub-view each session was left on, chosen by the person or by its agent; remembered by this browser (`lib/previewpanels.ts`). */
const chosen = ref<Record<string, string>>(readChosen(localStorage));
/**
 * The sub-view of the Aperçu shown for the selected session: the one chosen for it while it can be opened, else the first that has
 * something to show. Setting it is choosing it.
 */
export const previewSub = computed<string>({
  get: () => offered.value.sub,
  set: (key) => choose(useMaalem().selectedId ?? "", key),
});
function choose(session: string, key: string | undefined) {
  if (!session || chosen.value[session] === key) return;
  chosen.value = keepChosen(chosen.value, session, key);
  localStorage.setItem(CHOSEN_KEY, JSON.stringify(chosen.value));
}
/** The human wants every panel, the ones with nothing to show included. */
export const showAllPreviews = ref(false);
/** Every sub-view that exists, whatever the workspace shows. */
export const allPreviewEntries = computed<{ key: string; label: string }[]>(() => [
  { key: "artifacts", label: t("artifacts.title") },
  { key: "services", label: "Services" },
  { key: "web", label: "Web" },
  { key: "api", label: "API" },
  ...previewTabs.value.map((p) => ({ key: `ext:${p.ext}:${p.id}`, label: p.label })),
]);
/** The sub-views this workspace allows (a phone app: the simulator; a web app: the web view; …). */
const allowedEntries = computed(() => {
  const keep = enabledPreviewKeys(useMaalem().setting<string>("preview.tabs"), allPreviewEntries.value.map((e) => e.key));
  return allPreviewEntries.value.filter((e) => keep.includes(e.key));
});

/** The panel a person is looking at is never taken away from under them. */
const onScreen = () => {
  if (isMobile.value && !mobileDetail.value) return false; // a phone on its list page shows no session view
  const t = useEditor().shownTab;
  return t?.kind === "panel" && t.panel === "preview";
};

const usefulKeys = computed(() => {
  const store = useMaalem();
  const id = store.selectedId ?? "";
  const hasArtifacts = () => viewableFiles(store.changedFiles[id] ?? {}).length > 0 || imageCalls(store.transcript).length > 0;
  return usefulPreviewKeys(allowedEntries.value.map((e) => e.key), store.previewStates[id], hasArtifacts);
});
const offered = computed(() => offeredPreview(allowedEntries.value.map((e) => e.key), usefulKeys.value, chosen.value[useMaalem().selectedId ?? ""]));
/** The sub-views offered for the selected session: those with something to show, asked for by its agent, or opened by hand. */
export const previewEntries = computed(() => (showAllPreviews.value ? allowedEntries.value : allowedEntries.value.filter((e) => offered.value.keys.includes(e.key))));
/** The others: "Others" on the Preview's line, or the "show all" button of a phone. */
export const hiddenPreviewEntries = computed(() => allowedEntries.value.filter((e) => !previewEntries.value.includes(e)));
/** How many the "show all" button would add. */
export const hiddenPreviewCount = computed(() => allowedEntries.value.filter((e) => !offered.value.keys.includes(e.key)).length);

function showForAgent(key: string, label: string) {
  const store = useMaalem();
  const editor = useEditor();
  const open = () => {
    previewSub.value = key;
    editor.openPanel("preview"); // in the pane: beside the conversation rather than over it
    if (isMobile.value) mobileDetail.value = true;
  };
  // never pull someone away from a page they are on; on a phone, never from what they are reading
  if (store.view.kind === "session" && !isMobile.value) open();
  else toast(t("preview.agentShows", { panel: label }), { action: { label: t("preview.open"), onClick: open } });
}

/** Called once from App's setup (the store needs pinia, which is not there when this module loads). */
export function watchPreviewEntries() {
  const store = useMaalem();
  // what is looked at without having been chosen stays too: it does not give way to a panel that becomes useful meanwhile
  watch([onScreen, () => store.selectedId, () => !!store.previewStates[store.selectedId ?? ""]], ([on, id, answered]) => {
    if (on && id && answered) choose(id, previewSub.value);
  });

  const ask = () => {
    if (store.selectedId && store.connected) store.send({ t: "preview_state", session: store.selectedId });
  };
  const visible = () => document.visibilityState === "visible" && ask();
  document.addEventListener("visibilitychange", visible);
  watch(() => [store.selectedId, store.connected], () => ((showAllPreviews.value = false), ask()), { immediate: true });
  setInterval(visible, 10_000); // servers, emulators and machines come and go

  watch(() => store.agentPreview, (a) => {
    if (!a) return;
    // no answer from the daemon yet: vouch for nothing else than what the agent asks (without `useful`, everything would show)
    const state: PreviewState = store.previewStates[a.session] ?? { hidden: [], shown: [], useful: [] };
    const without = (list: string[]) => list.filter((k) => k !== a.panel);
    store.previewStates[a.session] = a.action === "show"
      ? { ...state, hidden: without(state.hidden), shown: [...without(state.shown), a.panel], ...(a.url && (a.panel === "web" || a.panel === "api") ? { [a.panel]: a.url } : {}) }
      : { ...state, shown: without(state.shown), hidden: [...without(state.hidden), a.panel] };
    // the next time that session's Aperçu opens, it is on what its agent showed; what the agent hides is no longer the choice
    if (a.action === "show") choose(a.session, a.panel);
    else if (chosen.value[a.session] === a.panel && !(a.session === store.selectedId && onScreen())) choose(a.session, undefined);
    const entry = allowedEntries.value.find((e) => e.key === a.panel);
    if (a.action === "show" && entry && a.session === store.selectedId) showForAgent(entry.key, entry.label);
  });
}
