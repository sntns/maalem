<script setup lang="ts">
import { ArrowLeft, ExternalLink, FileImage, FileText, Sparkles } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import Markdown from "./Markdown.vue";
import ToolImages from "./ToolImages.vue";
import { Button } from "@/components/ui/button";
import { framed, publishedPages } from "@/lib/artifactframe";
import { imageCalls, viewableFiles } from "@/lib/artifacts";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** What the selected session made that can be looked at: its new and changed documents, and the pictures its tools returned. */
const { t } = useI18n();
const store = useMaalem();
const editor = useEditor();
const PAGE = 12;
const shown = ref(PAGE);
watch(
  () => store.selectedId,
  () => {
    shown.value = PAGE;
    store.loadFiles();
  },
  { immediate: true },
);
const files = computed(() => viewableFiles(store.selectedId ? (store.changedFiles[store.selectedId] ?? {}) : {}));
// it lists what the whole conversation produced: opening it asks for the part a first load left out
watch(() => [store.selectedId, store.connected, store.partial[store.selectedId ?? ""]], () => store.loadEarlier(), { immediate: true });
const calls = computed(() => imageCalls(store.transcript).reverse());
const pages = computed(() => publishedPages(store.events[store.selectedId ?? ""] ?? []));
/** The published page on screen, in place of the list. */
const reading = ref("");
const page = computed(() => pages.value.find((p) => p.id === reading.value));
const content = computed(() => (page.value ? store.published[`${store.selectedId}/${page.value.id}`] : undefined));
watch(() => store.selectedId, () => (reading.value = ""));
// asked for when opened, and again after a reconnection if it never came
watch(() => [reading.value, store.connected] as const, () => {
  if (reading.value && !content.value && store.selectedId) store.openArtifact(store.selectedId, reading.value);
});
const open = (path: string) => store.selectedId && editor.openDocument(store.selectedId, path);
</script>

<template>
  <div v-if="page" class="flex h-full min-h-0 flex-col">
    <div class="flex shrink-0 items-center gap-1 border-b px-3 py-1 text-sm">
      <Button size="icon" variant="ghost" class="size-8" :title="t('common.back')" :aria-label="t('common.back')" @click="reading = ''"><ArrowLeft class="size-4" /></Button>
      <span class="min-w-0 flex-1 truncate font-medium">{{ page.title }}</span>
      <a :href="page.url" target="_blank" rel="noreferrer" class="flex min-h-8 shrink-0 items-center gap-1 rounded px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"><ExternalLink class="size-3.5" /> {{ t("artifacts.openOnClaude") }}</a>
    </div>
    <p v-if="!content" class="p-3 text-sm text-muted-foreground">{{ t("artifacts.loading") }}</p>
    <div v-else-if="content.type === 'markdown'" class="min-h-0 flex-1 overflow-auto p-4"><Markdown :text="content.content" /></div>
    <!-- scripts without same-origin: the page an agent wrote reaches nothing of this one -->
    <iframe v-else :srcdoc="framed(content.content)" sandbox="allow-scripts" class="min-h-[60dvh] w-full flex-1 border-0 bg-white" :title="page.title" />
  </div>
  <div v-else class="flex flex-col gap-4 px-4 py-3 text-sm">
    <p v-if="!files.length && !calls.length && !pages.length" class="text-muted-foreground">{{ t("artifacts.none") }}</p>
    <section v-if="pages.length">
      <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{{ t("artifacts.published") }}</h3>
      <button v-for="p in pages" :key="p.id" type="button" class="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left hover:bg-accent" @click="reading = p.id">
        <Sparkles class="size-4 shrink-0 text-muted-foreground" />
        <span class="min-w-0 flex-1 truncate">{{ p.title }}</span>
      </button>
    </section>
    <section v-if="files.length">
      <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{{ t("artifacts.files") }}</h3>
      <button v-for="f in files" :key="f.path" type="button" class="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left hover:bg-accent" @click="open(f.path)">
        <component :is="f.image ? FileImage : FileText" class="size-4 shrink-0 text-muted-foreground" />
        <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ f.path }}</span>
      </button>
    </section>
    <section v-if="calls.length" class="flex flex-col gap-3">
      <h3 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{{ t("artifacts.images") }}</h3>
      <div v-for="c in calls.slice(0, shown)" :key="c.id">
        <p class="mb-1 truncate font-mono text-xs text-muted-foreground" :title="c.label">{{ c.label }}</p>
        <ToolImages :tool-call-id="c.id" />
      </div>
      <Button v-if="calls.length > shown" variant="outline" size="sm" class="self-start" @click="shown += PAGE">{{ t("artifacts.more") }}</Button>
    </section>
  </div>
</template>
