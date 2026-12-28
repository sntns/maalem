<script setup lang="ts">
import { computed } from "vue";
import MoreText from "./MoreText.vue";

/** A section of a page: its heading with its action at the right, then a card of rows (`PageRow`), then at most a line of help. */
const props = defineProps<{ title?: string; hint?: string; details?: string; /** Said in the card when it holds nothing. */ empty?: string; /** No card around the content. */ bare?: boolean; /** Its name in links to this page. */ place?: string }>();
const label = computed(() => props.title || undefined);
</script>

<template>
  <section :aria-label="label" :data-place="place" class="mt-6.5 scroll-mt-4">
    <div v-if="title || $slots.action" class="mb-2 flex min-h-8 items-center gap-3">
      <h2 class="min-w-0 flex-1 truncate text-sm font-semibold">{{ title }}</h2>
      <slot name="action" />
    </div>
    <slot v-if="bare" />
    <div v-else class="divide-y divide-border/80 rounded-xl border bg-card">
      <slot name="form" />
      <p v-if="empty" class="flex min-h-15 items-center px-4 py-3 text-[0.8125rem] text-muted-foreground">{{ empty }}</p>
      <slot v-else />
    </div>
    <p v-if="hint || $slots.hint" class="mt-2.5 text-[0.78125rem] leading-normal text-muted-foreground"><slot name="hint"><MoreText :text="hint!" :details="details"><template v-if="$slots.details" #default><slot name="details" /></template></MoreText></slot></p>
  </section>
</template>
