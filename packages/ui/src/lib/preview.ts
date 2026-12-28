import type { PreviewState } from "@maalem/protocol";
import { computed, ref, watch } from "vue";
import { toast } from "vue-sonner";
import { t } from "@/i18n";
import { previewTabs } from "@/extensions/host";
import { imageCalls, viewableFiles, writtenBy } from "@/lib/artifacts";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { askedPanels, CHOSEN_KEY, keepChosen, readChosen, usefulPreviewKeys, viewToShow } from "@/lib/previewpanels";
import { rowOfViews } from "@/lib/previewtabs";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** The sub-view each session was left on, chosen by the person or by its agent; remembered by this browser (`lib/previewpanels.ts`). */
const chosen = ref<Record<string, string>>(readChosen(localStorage));
/**
 * The view shown for the selected session when its pane is on one of them: the one chosen for it, else the first that has something to
 * show. Setting it is choosing it.
 */
export const previewSub = computed<string>({
  get: () => viewToShow({ ...cut.value, useful: usefulKeys.value, choice: chosen.value[useMaalem().selectedId ?? ""] }),
  set: (key) => choose(useMaalem().selectedId ?? "", key),
});
function choose(session: string, key: string | undefined) {
  if (!session || chosen.value[session] === key) return;
  chosen.value = keepChosen(chosen.value, session, key);
  localStorage.setItem(CHOSEN_KEY, JSON.stringify(chosen.value));
}
/** Every view of a session beside the code, whatever the workspace shows, in the order of the row. */
export const allPreviewEntries = computed<{ key: string; label: string; adminOnly?: boolean }[]>(() => [
  { key: "web", label: "Web" },
  { key: "api", label: "API" },
  { key: "services", label: "Services" },
  ...previewTabs.value.map((p) => ({ key: `ext:${p.ext}:${p.id}`, label: p.label, adminOnly: p.adminOnly })),
  { key: "artifacts", label: t("artifacts.title") },
]);
/** Those this person may use: a member is not shown what the daemon refuses them. */
const myEntries = computed(() => allPreviewEntries.value.filter((e) => !e.adminOnly || useMaalem().isAdmin));
const keysOf = (list: { key: string }[]) => list.map((e) => e.key);
const cut = computed(() => {
  const store = useMaalem();
  return rowOfViews({ setting: store.setting<string>("preview.tabs"), all: keysOf(allPreviewEntries.value), mine: keysOf(myEntries.value), asked: askedPanels(store.events[store.selectedId ?? ""] ?? []) });
});
const entriesOf = (keys: string[]) => myEntries.value.filter((e) => keys.includes(e.key));
/** The views in the row of tabs of the selected session: the workspace's choice, plus what the session's agent asked for (`addedPreviewKeys`). */
export const rowPreviewEntries = computed(() => entriesOf(cut.value.row));
export const addedPreviewKeys = computed(() => cut.value.added);
/** The others, named in the row's "More". */
export const morePreviewEntries = computed(() => entriesOf(cut.value.more));

/** The panel a person is looking at is never taken away from under them. */
const onScreen = () => {
  if (isMobile.value && !mobileDetail.value) return false; // a phone on its list page shows no session view
  const t = useEditor().shownTab;
  return t?.kind === "panel" && t.panel === "preview";
};

const usefulKeys = computed(() => {
  const store = useMaalem();
  const id = store.selectedId ?? "";
  const hasArtifacts = () => viewableFiles(writtenBy(store, id)).length > 0 || imageCalls(store.transcript).length > 0 || (store.events[id] ?? []).some((e) => e.kind === "artifact");
  return usefulPreviewKeys(keysOf(myEntries.value), store.previewStates[id], hasArtifacts);
});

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
  watch(() => [store.selectedId, store.connected], ask, { immediate: true });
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
    const entry = myEntries.value.find((e) => e.key === a.panel);
    if (a.action === "show" && entry && a.session === store.selectedId) showForAgent(entry.key, entry.label);
  });
}
