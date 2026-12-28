<script setup lang="ts">
import { FileText } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { AttachmentRef } from "@maalem/protocol";
import { promptPictures, sizeLabel } from "@/lib/attachments";
import { openImage } from "@/lib/lightbox";
import { useMaalem } from "@/stores/maalem";

/**
 * What the person attached to a prompt, in their bubble: pictures fetched from the daemon only once the bubble is on screen (the log
 * only names them) and kept in a bounded cache (`promptPictures`), files as chips.
 */
const props = defineProps<{ session: string; list: AttachmentRef[] }>();
const { t } = useI18n();
const store = useMaalem();
const images = computed(() => props.list.filter((a) => a.kind === "image"));
const files = computed(() => props.list.filter((a) => a.kind !== "image"));
const keyOf = (a: AttachmentRef) => `${props.session}\0${a.id}`;

/** Asks for the pictures not in the cache (once each while asked: the store keeps the request until its answer). */
function load() {
  for (const a of images.value) if (!promptPictures.has(keyOf(a))) store.loadAttachment(props.session, a.id);
}
// an answer moves from the store to the bounded cache, so the store does not keep it for the page's life
watch(
  () => images.value.map((a) => store.attachmentData[keyOf(a)]),
  () => {
    for (const a of images.value) {
      const k = keyOf(a);
      const got = store.attachmentData[k];
      if (!got) continue;
      promptPictures.put(k, got);
      delete store.attachmentData[k];
    }
  },
  { immediate: true },
);

const root = ref<HTMLElement>();
let seen: IntersectionObserver | undefined;
onMounted(() => {
  if (!images.value.length) return;
  if (typeof IntersectionObserver === "undefined") return load();
  seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && load(), { rootMargin: "200px" });
  if (root.value) seen.observe(root.value);
});
onBeforeUnmount(() => seen?.disconnect());

const got = (a: AttachmentRef) => promptPictures.get(keyOf(a));
const src = (a: AttachmentRef) => {
  const d = got(a);
  return d?.data ? `data:${d.mime ?? a.mime};base64,${d.data}` : undefined;
};
</script>

<template>
  <div ref="root" class="flex max-w-full flex-wrap justify-end gap-1.5">
    <template v-for="a in images" :key="a.id">
      <button v-if="src(a)" type="button" class="overflow-hidden rounded-lg border bg-card/50" :title="t('transcriptView.openAttachment', { name: a.name })" @click="openImage(src(a)!)">
        <img :src="src(a)" :alt="a.name" class="max-h-32 max-w-48 object-contain" />
      </button>
      <!-- dropped from the cache while off screen, or not asked yet: a tap asks again -->
      <button v-else type="button" class="grid h-20 w-28 place-items-center rounded-lg border bg-muted/40 px-2 text-center text-[0.6875rem] text-muted-foreground" :title="a.name" @click="load">
        {{ got(a)?.found === false ? t("transcriptView.attachmentGone", { name: a.name }) : t("artifacts.loading") }}
      </button>
    </template>
    <span v-for="a in files" :key="a.id" class="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 text-[0.75rem]" :title="a.name">
      <FileText class="size-3.5 shrink-0 text-muted-foreground" />
      <span class="truncate">{{ a.name }}</span>
      <span class="shrink-0 text-muted-foreground">{{ sizeLabel(a.size) }}</span>
    </span>
  </div>
</template>
