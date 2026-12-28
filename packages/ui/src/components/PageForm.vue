<script setup lang="ts">
import { nextTick, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";

/** The small form a section's button opens, at the top of its card: labelled fields (`PageField`), then Cancel and what it does. Escape cancels, unless it closed a menu of the form. */
defineProps<{ submit: string; disabled?: boolean }>();
const emit = defineEmits<{ submit: []; cancel: [] }>();
const { t } = useI18n();
const form = ref<HTMLFormElement>();
// the button that opened it was clicked to write in it
onMounted(() => nextTick(() => form.value?.querySelector<HTMLElement>("input, textarea")?.focus()));
</script>

<template>
  <form ref="form" class="grid gap-3 rounded-t-xl bg-muted/40 p-4 last:rounded-b-xl md:grid-cols-2" @submit.prevent="!disabled && emit('submit')" @keydown.esc.stop="$event.defaultPrevented || emit('cancel')">
    <slot />
    <div class="flex items-center justify-end gap-2 md:col-span-2">
      <span class="min-w-0 flex-1 text-[0.78125rem] text-muted-foreground"><slot name="note" /></span>
      <Button type="button" size="sm" variant="ghost" @click="emit('cancel')">{{ t("common.cancel") }}</Button>
      <Button type="submit" size="sm" :disabled="disabled">{{ submit }}</Button>
    </div>
  </form>
</template>
