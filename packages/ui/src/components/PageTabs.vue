<script setup lang="ts" generic="K extends string">
import { nextTick, onMounted, ref, watch } from "vue";
import { cn } from "@/lib/utils";

/** The tabs of a page, as words over a line. On a narrow screen they scroll sideways, the one shown always in view. */
const props = defineProps<{ tabs: { key: K; label: string }[]; label: string }>();
const model = defineModel<K>({ required: true });
const nav = ref<HTMLElement>();
const reveal = () => nextTick(() => {
  const el = nav.value?.querySelector<HTMLElement>("[aria-current]");
  if (nav.value && el) nav.value.scrollLeft = el.offsetLeft - (nav.value.clientWidth - el.offsetWidth) / 2;
});
onMounted(reveal);
watch(() => props.tabs.map((t) => t.key).join() + model.value, reveal);
</script>

<template>
  <nav ref="nav" :aria-label="label" class="relative mt-5 flex gap-5.5 overflow-x-auto overflow-y-hidden border-b [scrollbar-width:none] max-md:-mx-4 max-md:px-4">
    <button
      v-for="x in tabs"
      :key="x.key"
      type="button"
      :aria-current="model === x.key ? 'page' : undefined"
      :class="cn('grid shrink-0 whitespace-nowrap pb-2.5 pt-1 text-left text-[0.84375rem] outline-none focus-visible:text-foreground focus-visible:underline', model === x.key ? 'font-semibold shadow-[inset_0_-2px_var(--foreground)]' : 'text-muted-foreground hover:text-foreground')"
      @click="model = x.key"
    >
      <!-- the bold text keeps its room: the tabs do not move when one is chosen -->
      <span class="col-start-1 row-start-1">{{ x.label }}</span>
      <span class="invisible col-start-1 row-start-1 font-semibold" aria-hidden="true">{{ x.label }}</span>
    </button>
  </nav>
</template>
