<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";

/** Something of the page that must be seen before the rest. */
</script>

<template>
  <div role="note" class="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[0.8125rem] leading-normal text-amber-300"><TriangleAlert class="mt-0.5 size-4 shrink-0" /><div class="min-w-0 flex-1"><slot /></div></div>
</template>
