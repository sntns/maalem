<script setup lang="ts">
import { Ellipsis } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { openMenuUnder, type MenuItem } from "@/lib/contextmenu";
import { cn } from "@/lib/utils";

/** The "⋯" at the end of a row: what is done rarely, or cannot be undone. */
defineProps<{ items: (MenuItem | false | undefined)[]; label?: string; class?: string; /** The menu opens towards the right: the button is not at the end of its line. */ start?: boolean }>();
const { t } = useI18n();
</script>

<template>
  <button type="button" :class="cn('-mr-1.5 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground max-md:size-9', $props.class)" aria-haspopup="menu" :title="label ?? t('page.actions')" :aria-label="label ?? t('page.actions')" @click="openMenuUnder($event, items, !start)"><Ellipsis class="size-4" /></button>
</template>
