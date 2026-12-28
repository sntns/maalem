<script setup lang="ts">
/** Lines added and removed, wherever changes are counted; what is zero is not written. */
defineProps<{ adds?: number | null; dels?: number | null }>();
</script>

<template>
  <span class="inline-flex shrink-0 gap-1.5 whitespace-nowrap tabular-nums"><span v-if="adds" class="text-emerald-400">+{{ adds }}</span><span v-if="dels" class="text-red-400">−{{ dels }}</span></span>
</template>
