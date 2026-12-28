<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { firstSentence, type Carried } from "@/lib/carried";

/** What Maalem told the agent by itself: one thin line in the middle, its whole text on a click. */
const props = defineProps<{ notice: Extract<Carried, { kind: "notice" }> }>();
const { t } = useI18n();
const open = ref(false);
const short = computed(() => (props.notice.about === "other" ? firstSentence(props.notice.text) : t(`transcriptView.notice.${props.notice.about}`)));
</script>

<template>
  <div class="flex min-w-0 flex-col items-center gap-1 text-xs text-muted-foreground">
    <button type="button" class="max-w-full truncate hover:text-foreground hover:underline" :aria-expanded="open" :title="t('transcriptView.noticeTitle')" @click="open = !open">{{ short }}</button>
    <p v-if="open" class="max-w-prose whitespace-pre-wrap break-words rounded-lg border px-3 py-1.5">{{ notice.text }}</p>
  </div>
</template>
