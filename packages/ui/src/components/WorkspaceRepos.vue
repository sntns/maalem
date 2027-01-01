<script setup lang="ts">
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";
import FileTab from "./FileTab.vue";
import SideColumn from "./SideColumn.vue";
import MissingRepos from "./MissingRepos.vue";
import SidebarRepos from "./SidebarRepos.vue";
import { isMobile } from "@/lib/mobile";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * The code of the workspace without any session: its repositories' own folders, each with the branch it is on, read-only. What a session
 * works on is a copy, read on that session's page. A phone shows the tree, or the file.
 */
const store = useMaalem();
const editor = useEditor();
const { t } = useI18n();
// a file kept from another workspace, or of a repository taken out of this one, is not shown
const file = computed(() => {
  const v = store.view;
  return v.kind === "repos" && v.repo && v.path && store.wsRepos.some((r) => r.id === v.repo) ? { repo: v.repo, path: v.path } : undefined;
});
function pick(repo: string, path: string, line?: number) {
  editor.showRepoLine(repo, path, line);
  store.view = { kind: "repos", repo, path };
}
// a terminal or an editor changes these folders without a word: read again each time the page opens
watch(() => store.wsRepos.map((r) => r.id).join(), () => store.wsRepos.forEach((r) => r.missing || store.refreshRepo(r.id)), { immediate: true });
</script>

<template>
  <div class="flex h-full min-h-0">
    <SideColumn name="repos" :width="288">
      <template #side><div v-if="!isMobile || !file" class="flex min-h-0 flex-1 flex-col pt-3"><MissingRepos class="mx-3 mb-3 shrink-0" /><SidebarRepos only="repos" :pick="pick" /></div></template>
      <FileTab v-if="file" :key="`${file.repo}:${file.path}`" scope="repo" :owner="file.repo" :path="file.path" :pick="pick" />
      <p v-else-if="!isMobile && store.wsRepos.length" class="m-auto max-w-80 p-6 text-center text-[0.8125rem] leading-relaxed text-muted-foreground">{{ t("workspacePage.pickAFile") }}</p>
    </SideColumn>
  </div>
</template>
