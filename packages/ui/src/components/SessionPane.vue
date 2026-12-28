<script setup lang="ts">
import { X } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import PaneControls from "./PaneControls.vue";
import PreviewBar from "./PreviewBar.vue";
import TabContent from "./TabContent.vue";
import FileIcon from "@/components/FileIcon.vue";
import { openMenu } from "@/lib/contextmenu";
import { PANE_PANELS, tabKey, type Tab } from "@/lib/editorlayout";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";

/**
 * The pane at the right of the Transcript: Review, Files and the Aperçu, always offered, then the open files, as its tabs. It
 * stays mounted while closed so its views keep their state; what it shows is taken out of the KeepAlive when it closes, which
 * pauses them (`onDeactivated`).
 */
const { t: tr } = useI18n();
const editor = useEditor();
const files = computed(() => editor.view.tabs.flatMap((t) => (t.kind === "file" ? [{ id: t.id, path: t.path, name: t.path.split("/").pop() ?? t.path }] : [])));
const shown = (id: string) => editor.view.active === id;
const tab = (on: boolean) => cn("relative flex shrink-0 items-center gap-1.5 text-[0.8125rem]", on ? "font-semibold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground" : "text-muted-foreground hover:text-foreground");
function tabMenu(e: MouseEvent, t: Pick<Tab, "id">) {
  openMenu(e, [
    { label: tr("editor.close"), action: () => editor.close(t.id) },
    { label: tr("editor.closeOthers"), disabled: files.value.length < 2, action: () => editor.closeOthers(t.id) },
  ]);
}
</script>

<template>
  <section class="flex h-full min-h-0 min-w-0 flex-col bg-background">
    <div class="flex h-10 shrink-0 items-stretch border-b pl-4 pr-1.5">
      <div class="flex min-w-0 flex-1 items-stretch gap-4 overflow-x-auto [scrollbar-width:none]" role="tablist">
        <button v-for="p in PANE_PANELS" :key="p" type="button" role="tab" :aria-selected="shown(tabKey({ kind: 'panel', panel: p }))" :class="tab(shown(tabKey({ kind: 'panel', panel: p })))" @click="editor.openPanel(p)">{{ tr(`session.${p}`) }}</button>
        <button
          v-for="f in files"
          :key="f.id"
          type="button"
          role="tab"
          :aria-selected="shown(f.id)"
          :title="f.path"
          :class="cn('group max-w-[14rem]', tab(shown(f.id)))"
          @click="editor.activate(f.id)"
          @auxclick.middle.prevent="editor.close(f.id)"
          @contextmenu="tabMenu($event, f)"
        >
          <FileIcon :name="f.path" />
          <span class="truncate">{{ f.name }}</span>
          <span class="grid size-4 shrink-0 place-items-center rounded opacity-60 hover:bg-accent hover:opacity-100" :title="tr('editor.close')" @click.stop="editor.close(f.id)"><X class="size-3" /></span>
        </button>
      </div>
      <PaneControls />
    </div>
    <PreviewBar v-if="shown(tabKey({ kind: 'panel', panel: 'preview' }))" />
    <div class="relative min-h-0 flex-1">
      <KeepAlive :max="24">
        <TabContent v-if="editor.shownTab" :key="editor.shownTab.id" :tab="editor.shownTab" />
      </KeepAlive>
    </div>
  </section>
</template>
