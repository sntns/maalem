import type { UiApi } from "@maalem/ext-api";
import { ref } from "vue";

/**
 * Whether the current workspace has a repository on this extension's forge, for `activityItem({ when })`. Asked once per set of
 * repositories, when the column first reads it (so never for an extension that is not loaded); undefined until the daemon has answered
 * about these repositories (`of`: the ones an answer is about, so that one asked for another workspace is not taken for this one's).
 */
export function hostedHere(api: UiApi): () => boolean | undefined {
  const known = ref<Record<string, boolean>>({});
  let asked = "";
  api.on("hosted", (d) => {
    const { repos, of } = d as { repos: string[]; of?: string[] };
    known.value = { ...known.value, ...Object.fromEntries((of ?? repos).map((id) => [id, repos.includes(id)])) };
  });
  return () => {
    const ids = api.workspaceRepos().map((r) => r.id);
    const key = ids.join();
    if (key && key !== asked) {
      asked = key;
      queueMicrotask(() => api.send("hosted"));
    }
    if (ids.some((id) => known.value[id])) return true;
    return ids.every((id) => id in known.value) ? false : undefined;
  };
}
