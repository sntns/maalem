import type { UiApi } from "@maalem/ext-api";
import { ref } from "vue";

/**
 * Whether the current workspace has a repository on this extension's forge, for `activityItem({ when })`. Asked once per set of
 * repositories, when the column first reads it (so never for an extension that is not loaded); false until the daemon has answered.
 */
export function hostedHere(api: UiApi): () => boolean {
  const hosted = ref<string[]>([]);
  let asked = "";
  api.on("hosted", (d) => (hosted.value = (d as { repos: string[] }).repos));
  return () => {
    const ids = api.workspaceRepos().map((r) => r.id);
    const key = ids.join();
    if (key && key !== asked) {
      asked = key;
      queueMicrotask(() => api.send("hosted"));
    }
    return ids.some((id) => hosted.value.includes(id));
  };
}
