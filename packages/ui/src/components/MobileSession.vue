<script setup lang="ts">
import { ChevronLeft, Ellipsis, FolderTree, ShieldCheck } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import RenameField from "./RenameField.vue";
import SessionLinks from "./SessionLinks.vue";
import SessionMessages from "./SessionMessages.vue";
import StateBadge from "./StateBadge.vue";
import SessionPanel from "./SessionPanel.vue";
import TabContent from "./TabContent.vue";
import { openMenu } from "@/lib/contextmenu";
import { sessionMenu } from "@/lib/sessionmenu";
import FileIcon from "@/components/FileIcon.vue";
import { activePanel } from "@/lib/activity";
import { mobileDetail } from "@/lib/mobile";
import { hiddenPreviewCount, showAllPreviews } from "@/lib/preview";
import { isShown, openView, sessionViews } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * One session full screen on a phone: a header with a back arrow, then the same views as the desktop's left bar, as chips, one at a
 * time: Transcript, Fichiers (the session's explorer, which is a list page here), Review, the Aperçu sub-views (Services, Web, API, …), then the open files.
 */
const store = useMaalem();
const { t } = useI18n();
const editor = useEditor();
// one thing at a time: the pane's tab when it is open, the Transcript otherwise
const files = computed(() => editor.view.tabs.flatMap((t) => (t.kind === "file" ? [{ id: t.id, active: editor.shownTab?.id === t.id, path: t.path }] : [])));
const fileName = (p: string) => p.split("/").pop() ?? p;
const viewsBefore = computed(() => sessionViews.value.filter((v) => v.panel === "transcript"));
const viewsAfter = computed(() => sessionViews.value.filter((v) => v.panel !== "transcript"));
const showing = (v: (typeof sessionViews.value)[number]) => isShown(v);
function openFiles() {
  activePanel.value = "explorer";
  mobileDetail.value = false;
}
const chip = (on: boolean) => cn("flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs", on ? "bg-accent text-foreground" : "text-muted-foreground");
// back to the list: the next session opened starts on its Transcript
const back = () => {
  mobileDetail.value = false;
  editor.closePane();
};
function more(e: MouseEvent) {
  if (store.selected) openMenu(e, sessionMenu(store.selected, { where: "page", resume: true }));
}
/** The desktop says it on hover; a phone has no hover, so a tap on the shield says what the agent can reach. */
function confinement(e: MouseEvent) {
  const c = store.meta.confinement;
  if (!c) return;
  openMenu(e, [{ label: t("app.confinedTitle", { writable: c.writable?.join(", ") ?? "", denyRead: c.denyRead?.join(", ") ?? "" }), disabled: true, action: () => {} }]);
}
</script>

<template>
  <main class="flex h-full min-h-0 flex-col">
    <header class="flex shrink-0 items-center gap-1 border-b px-1 py-1">
      <button type="button" class="grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground active:bg-accent" :aria-label="t('session.backToList')" @click="back"><ChevronLeft class="size-6" /></button>
      <RenameField v-if="store.selected && store.renaming === store.selected.id" :key="store.selected.id" />
      <span v-else class="min-w-0 flex-1 truncate text-sm font-medium">{{ store.selected?.title ?? t("newSession.newSession") }}</span>
      <StateBadge v-if="store.selected" :state="store.selected.state" class="shrink-0" />
      <button v-if="store.meta.confinement?.mode === 'files'" type="button" class="grid size-8 shrink-0 place-items-center rounded-md text-emerald-500 active:bg-accent" :aria-label="t('app.confined')" @click="confinement"><ShieldCheck class="size-4" /></button>
      <button type="button" class="grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground active:bg-accent" :aria-label="t('common.more')" @click="more"><Ellipsis class="size-5" /></button>
    </header>
    <div class="flex shrink-0 gap-1 overflow-x-auto border-b px-2 py-1.5" role="tablist">
      <button v-for="v in viewsBefore" :key="v.key" type="button" role="tab" :aria-selected="showing(v)" :class="chip(showing(v))" @click="openView(v)"><component :is="v.icon" class="size-3.5" />{{ v.label }}</button>
      <button type="button" :class="chip(false)" @click="openFiles"><FolderTree class="size-3.5" />{{ t("session.files") }}</button>
      <button v-for="v in viewsAfter" :key="v.key" type="button" role="tab" :aria-selected="showing(v)" :class="chip(showing(v))" @click="openView(v)"><component :is="v.icon" class="size-3.5" />{{ v.label }}</button>
      <button v-if="hiddenPreviewCount" type="button" :class="chip(false)" :aria-pressed="showAllPreviews" @click="showAllPreviews = !showAllPreviews">{{ showAllPreviews ? t("preview.useful") : t("preview.all", { n: hiddenPreviewCount }) }}</button>
      <button v-for="x in files" :key="x.id" type="button" role="tab" :aria-selected="x.active" :class="chip(x.active)" @click="editor.activate(x.id)">
        <FileIcon :name="x.path" />{{ fileName(x.path) }}
      </button>
    </div>
    <SessionLinks class="max-h-[45%] overflow-y-auto" />
    <SessionMessages />
    <div class="relative min-h-0 flex-1">
      <KeepAlive :max="12">
        <TabContent v-if="editor.shownTab" :key="editor.shownTab.id" :tab="editor.shownTab" />
        <SessionPanel v-else key="transcript" panel="transcript" />
      </KeepAlive>
    </div>
  </main>
</template>
