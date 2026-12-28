<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";

/** One sentence, and the rest of what there is to know behind "more". */
defineProps<{ text: string; details?: string }>();
const { t } = useI18n();
const open = ref(false);
</script>

<template>
  <span>{{ text }}</span>
  <template v-if="details || $slots.default">
    {{ " " }}<button type="button" class="underline decoration-foreground/25 underline-offset-2 hover:text-foreground" :aria-expanded="open" @click="open = !open">{{ open ? t("page.less") : t("page.more") }}</button>
    <span v-if="open" class="mt-1.5 block"><slot>{{ details }}</slot></span>
  </template>
</template>
