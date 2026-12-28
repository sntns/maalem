<script setup lang="ts">
import { Eye, GitCompareArrows, X } from "@lucide/vue";
import { computed } from "vue";
import PaneControls from "./PaneControls.vue";
import { allPreviewEntries, previewSub } from "@/lib/preview";
import { previewView } from "@/lib/sessionviews";
import { useI18n } from "vue-i18n";
import TabContent from "./TabContent.vue";
import { openMenu } from "@/lib/contextmenu";
import { REVIEW, type PanePanel, type Tab } from "@/lib/editorlayout";
import type { Component } from "vue";
import FileIcon from "@/components/FileIcon.vue";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";

/**
 * The pane at the right of the Transcript: Review, the Aperçu and files, as its tabs. It stays mounted while closed so its
 * views keep their state; what it shows is taken out of the KeepAlive when it closes, which pauses them (`onDeactivated`).
 */
const { t: tr } = useI18n();
const editor = useEditor();

const PANELS: Record<PanePanel, { label: () => string; icon: typeof Eye }> = {
  review: { label: () => tr("session.review"), icon: GitCompareArrows },
  preview: { label: () => tr("session.preview"), icon: Eye },
};
const meta = (t: Tab): { label: string; title: string; icon?: Component } => {
  if (t.kind === "panel") {
    // named after what it shows (Terminal, Services…), as in the activity bar
    const sub = t.panel === "preview" ? allPreviewEntries.value.find((e) => e.key === previewSub.value) : undefined;
    if (sub) return { label: sub.label, icon: previewView(sub).icon, title: sub.label };
    const p = PANELS[t.panel as PanePanel];
    return { label: p.label(), icon: p.icon, title: p.label() };
  }
  const name = t.path.split("/").pop() ?? t.path;
  return { label: name, title: t.path };
};
const reviewShown = computed(() => editor.shownTab?.id === REVIEW);
const stripTabs = computed(() => editor.view.tabs.filter((t) => t.id !== REVIEW));
function tabMenu(e: MouseEvent, t: Tab) {
  openMenu(e, [
    { label: tr("editor.close"), action: () => editor.close(t.id) },
    { label: tr("editor.closeOthers"), disabled: stripTabs.value.length < 2, action: () => editor.closeOthers(t.id) },
  ]);
}
</script>

<template>
  <section class="flex h-full min-h-0 min-w-0 flex-col border-l bg-background">
    <!-- the Review has no tab: it draws its own line (ReviewBar) with the pane's buttons; the strip lists the other tabs -->
    <div v-if="!reviewShown" class="flex h-8 shrink-0 items-stretch border-b bg-muted/30">
      <div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" role="tablist">
        <button
          v-for="t in stripTabs"
          :key="t.id"
          type="button"
          role="tab"
          :aria-selected="t.id === editor.view.active"
          :title="meta(t).title"
          :class="cn('group flex max-w-[14rem] shrink-0 items-center gap-1.5 border-r px-3 py-1.5 text-xs', t.id === editor.view.active ? 'bg-background text-foreground' : 'text-muted-foreground hover:bg-accent/40')"
          @click="editor.activate(t.id)"
          @auxclick.middle.prevent="editor.close(t.id)"
          @contextmenu="tabMenu($event, t)"
        >
          <FileIcon v-if="t.kind === 'file'" :name="t.path" />
          <component :is="meta(t).icon" v-else class="size-3.5 shrink-0" />
          <span class="truncate">{{ meta(t).label }}</span>
          <span class="ml-1 grid size-4 shrink-0 place-items-center rounded opacity-0 hover:bg-accent group-hover:opacity-100" :class="t.id === editor.view.active && 'opacity-60'" :title="tr('editor.close')" @click.stop="editor.close(t.id)"><X class="size-3" /></span>
        </button>
      </div>
      <PaneControls />
    </div>
    <div class="relative min-h-0 flex-1">
      <KeepAlive :max="24">
        <TabContent v-if="editor.shownTab" :key="editor.shownTab.id" :tab="editor.shownTab" />
      </KeepAlive>
      <div v-if="!editor.view.tabs.length" class="grid h-full place-items-center text-sm text-muted-foreground">{{ tr("editor.noTab") }}</div>
    </div>
  </section>
</template>
