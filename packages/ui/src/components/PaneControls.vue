<script setup lang="ts">
import { Maximize2, Minimize2, X } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { useEditor } from "@/stores/editor";

/** The pane's own buttons: take the whole width or give it back, and close. At the end of the row of tabs, which names what it shows. */
const { t } = useI18n();
const editor = useEditor();
</script>

<template>
  <div class="flex shrink-0 items-center gap-0.5 text-muted-foreground">
    <button v-if="editor.view.maximized" type="button" class="rounded-md bg-accent p-1.5 text-foreground" :title="t('editor.restorePane')" :aria-label="t('editor.restorePane')" @click="editor.setMaximized(false)"><Minimize2 class="size-4" /></button>
    <button v-else type="button" class="rounded-md p-1.5 hover:bg-accent" :title="t('editor.maximizePane')" :aria-label="t('editor.maximizePane')" @click="editor.setMaximized(true)"><Maximize2 class="size-4" /></button>
    <button type="button" class="rounded-md p-1.5 hover:bg-accent" :title="t('editor.closePane')" :aria-label="t('editor.closePane')" @click="editor.closePane()"><X class="size-4" /></button>
  </div>
</template>
