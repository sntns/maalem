<script setup lang="ts">
import MoreText from "./MoreText.vue";
import RowMenu from "./RowMenu.vue";
import type { MenuItem } from "@/lib/contextmenu";
import { openMenu } from "@/lib/contextmenu";
import { cn } from "@/lib/utils";

/**
 * A row of a card: a label, one short sentence, and at the right a control of one fixed width (so every control of a page starts and
 * ends on the same lines), then the "⋯" of what can be done with it. On a phone a wide control goes under the text.
 */
defineProps<{ label?: string; hint?: string; details?: string; /** The control is a field or a menu, not a switch nor a word. */ field?: boolean; menu?: (MenuItem | false | undefined)[]; /** One line, less tall. */ compact?: boolean; warn?: boolean }>();
</script>

<template>
  <div :class="cn('flex items-center gap-x-6 gap-y-2 px-4 has-[p_[aria-expanded=true]]:items-start', compact ? 'min-h-11 py-1.5' : 'min-h-15 py-2.5', field && 'max-md:flex-wrap')" @contextmenu="menu && openMenu($event, menu)">
    <slot name="lead" />
    <div :class="cn('min-w-0 flex-1', field && ($slots.lead ? 'max-md:basis-[70%]' : 'max-md:basis-full'))">
      <div class="flex min-w-0 items-center gap-1.5 text-[0.84375rem]"><slot name="label"><span class="min-w-0 truncate">{{ label }}</span></slot></div>
      <p v-if="hint || $slots.hint" :class="cn('text-[0.78125rem] leading-[1.45] break-words', warn ? 'text-amber-300' : 'text-muted-foreground')"><slot name="hint"><MoreText :text="hint!" :details="details"><template v-if="$slots.details" #default><slot name="details" /></template></MoreText></slot></p>
    </div>
    <div v-if="$slots.default" :class="cn('flex shrink-0 items-center justify-end', field && 'w-48 max-md:w-auto max-md:flex-1 max-md:basis-1/2')"><slot /></div>
    <RowMenu v-if="menu" :items="menu" class="z-10 -ml-2" />
  </div>
</template>
