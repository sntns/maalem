<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { cn } from "@/lib/utils";

/** A text of any length in three lines, with "Read" when there is more. `open`: whole from the start. */
const props = defineProps<{ text: string; open?: boolean }>();
const { t } = useI18n();
const el = ref<HTMLElement>();
const whole = ref(!!props.open);
const long = ref(false);
watch(() => props.open, (o) => o && (whole.value = true));
// what fits in three lines depends on the width: measured, not guessed from the length
const measure = () => { if (el.value && !whole.value) long.value = el.value.scrollHeight > el.value.clientHeight + 1; };
let seen: ResizeObserver | undefined;
onMounted(() => { seen = new ResizeObserver(measure); seen.observe(el.value!); });
onBeforeUnmount(() => seen?.disconnect());
watch(() => props.text, measure, { flush: "post" });
</script>

<template>
  <div>
    <p ref="el" :class="cn('whitespace-pre-wrap break-words', !whole && 'line-clamp-3')">{{ text }}</p>
    <button v-if="long" type="button" class="mt-1 text-[0.78125rem] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground" :aria-expanded="whole" @click="whole = !whole">{{ whole ? t("page.less") : t("page.read") }}</button>
  </div>
</template>
