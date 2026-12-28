<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { openMenuUnder } from "@/lib/contextmenu";
import { hiddenPreviewEntries, previewEntries } from "@/lib/preview";
import { isShown, openView, previewView } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";

/** The Aperçu's line under the pane's tabs: the views that have something to show for this session, the others in a menu. */
const { t } = useI18n();
const more = (e: MouseEvent) => openMenuUnder(e, hiddenPreviewEntries.value.map((x) => ({ label: x.label, icon: previewView(x).icon, action: () => openView(previewView(x)) })));
</script>

<template>
  <div class="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b px-3 text-[0.8125rem]" role="tablist" :aria-label="t('session.preview')">
    <button v-for="v in previewEntries.map(previewView)" :key="v.key" type="button" role="tab" :aria-selected="isShown(v)" :class="cn('h-6 shrink-0 rounded-md px-2', isShown(v) ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')" @click="openView(v)">{{ v.label }}</button>
    <button v-if="hiddenPreviewEntries.length" type="button" class="flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-muted-foreground hover:text-foreground" aria-haspopup="menu" @click="more">{{ t("preview.others") }} <ChevronDown class="size-3" /></button>
  </div>
</template>
