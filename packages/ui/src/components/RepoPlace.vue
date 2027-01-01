<script setup lang="ts">
import { FolderOpen } from "@lucide/vue";
import type { RepoInfo } from "@maalem/protocol";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import FolderPicker from "./FolderPicker.vue";
import PageField from "./PageField.vue";
import PageForm from "./PageForm.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMaalem } from "@/stores/maalem";

/** Where a repository whose folder is gone goes on: another folder of the daemon's machine, or a new clone. Its sessions and tasks stay its own. */
const props = defineProps<{ repo: RepoInfo }>();
const emit = defineEmits<{ done: [] }>();
const store = useMaalem();
const { t } = useI18n();
const path = ref("");
const url = ref("");
const picking = ref(false);
const busy = ref<"path" | "url">();
const error = ref("");
/** The folder that does not look like this repository: taken only if the person says so. */
const unsure = ref("");
const what = computed(() => (path.value.trim() ? { path: path.value.trim() } : url.value.trim() ? { url: url.value.trim() } : undefined));
async function go(to: { path: string } | { url: string } | undefined = what.value, anyway = false) {
  if (!to || busy.value) return;
  busy.value = "path" in to ? "path" : "url";
  error.value = unsure.value = "";
  const r = await store.relocateRepo(props.repo.id, { ...to, ...(anyway ? { anyway } : {}) });
  busy.value = undefined;
  if (r.error) error.value = r.error;
  else if (r.unsure) unsure.value = r.path ?? "";
  else emit("done");
}
</script>

<template>
  <FolderPicker v-if="picking" @pick="((path = $event), (url = ''), (picking = false))" @close="picking = false" />
  <PageForm :submit="t(busy === 'url' ? 'repoPlace.cloning' : busy ? 'repoPlace.checking' : path.trim() || !url.trim() ? 'repoPlace.use' : 'repoPlace.clone')" :disabled="!what || !!busy || !!unsure" @submit="go()" @cancel="emit('done')">
    <PageField :label="t('repoPlace.folder', { name: repo.name })" wide>
      <div class="flex gap-2"><Input v-model="path" :placeholder="t('workspaceView.pathPlaceholder')" class="bg-background text-[0.8125rem] dark:bg-background" @update:model-value="unsure = ''" /><Button type="button" variant="outline" @click="picking = true"><FolderOpen class="size-4" /> {{ t("workspaceView.pickFolder") }}</Button></div>
    </PageField>
    <PageField v-if="!path.trim()" :label="t('repoPlace.url')" :hint="t('repoPlace.urlHint')" wide>
      <Input v-model="url" placeholder="https://github.com/…" class="bg-background text-[0.8125rem] dark:bg-background" @update:model-value="unsure = ''" />
    </PageField>
    <p v-if="error" role="alert" class="text-[0.8125rem] text-red-400 md:col-span-2">{{ error }}</p>
    <div v-if="unsure" role="alert" class="flex flex-wrap items-center gap-2 text-[0.8125rem] text-amber-300 md:col-span-2">
      <span class="min-w-0 flex-1 basis-60">{{ t("repoPlace.unsure", { path: unsure, name: repo.name }) }}</span>
      <Button type="button" size="sm" variant="outline" @click="go({ path: unsure }, true)">{{ t("repoPlace.anyway") }}</Button>
    </div>
  </PageForm>
</template>
