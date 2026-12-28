import { onScopeDispose, watch } from "vue";
import { listEvery } from "@/lib/ci";
import { useMaalem } from "@/stores/maalem";

/** Keeps the CI of the workspace known: for its tab and its count, asked for by the page that draws them, never while nobody looks. */
export function watchCi(): void {
  const store = useMaalem();
  let asked = 0, busy = false;
  const look = async () => {
    const shown = store.view.kind === "ci";
    if (busy || !store.connected || !store.workspace || document.visibilityState !== "visible" || Date.now() - asked < listEvery(store.ciRepos ?? [], shown)) return;
    asked = Date.now();
    busy = true;
    await store.loadCi().finally(() => (busy = false));
  };
  const now = () => { asked = 0; void look(); };
  // another workspace, a repository added, the page opened: at once
  watch(() => [store.connected, store.workspace?.id, store.workspace?.repoIds.join(), store.view.kind === "ci"].join(), now, { immediate: true });
  const timer = setInterval(() => void look(), 3000);
  document.addEventListener("visibilitychange", look);
  onScopeDispose(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", look);
  });
}
