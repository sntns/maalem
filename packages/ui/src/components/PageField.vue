<script setup lang="ts">
import { cn } from "@/lib/utils";

/** A field of a `PageForm`, under its name. */
defineProps<{ label: string; wide?: boolean; hint?: string }>();
</script>

<template>
  <div :class="cn('grid min-w-0 content-start gap-1', wide && 'md:col-span-2')" role="group" :aria-label="label">
    <span class="text-xs text-muted-foreground">{{ label }}</span>
    <slot />
    <span v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</span>
  </div>
</template>
