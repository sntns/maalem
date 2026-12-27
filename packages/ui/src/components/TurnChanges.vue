<script setup lang="ts">
import { ChevronRight, FileDiff } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { openView, sessionViews } from "@/lib/sessionviews";
import type { TranscriptItem } from "@/lib/transcript";
import { turnFiles } from "@/lib/turns";
import { useMaalem } from "@/stores/maalem";

/** What a turn changed, whatever wrote the files; its diff opens in the Review view. */
const props = defineProps<{ item: Extract<TranscriptItem, { kind: "changes" }> }>();
const { t } = useI18n();
const store = useMaalem();
const open = ref(false);
// counted as the review's turns are (lib/turns.ts)
const f = computed(() => turnFiles(props.item.parts, (store.selected?.mounts.length ?? 0) > 1));
const own = computed(() => f.value.own);
const all = computed(() => f.value.files);
const incoming = computed(() => f.value.incoming);
const more = computed(() => f.value.more);
const counted = computed(() => f.value.counted);
const adds = computed(() => f.value.adds);
const dels = computed(() => f.value.dels);

function view() {
  store.setReviewScope({ scope: "turn", seq: props.item.seq });
  const review = sessionViews.value.find((v) => v.key === "review");
  if (review) openView(review);
}
</script>

<template>
  <div class="rounded-lg border bg-card/40 text-xs">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5">
      <button type="button" class="flex min-w-0 items-center gap-1.5 text-left hover:text-foreground" :aria-expanded="open" :title="t('turnChanges.show')" @click="open = !open">
        <ChevronRight class="size-3.5 shrink-0 text-muted-foreground transition-transform" :class="open && 'rotate-90'" />
        <FileDiff class="size-3.5 shrink-0 text-muted-foreground" />
        <span>{{ t("turnChanges.files", { count: counted.length + more }) }}</span>
        <span class="font-mono text-emerald-400">+{{ adds }}</span>
        <span class="font-mono text-red-400">−{{ dels }}</span>
      </button>
      <span v-if="item.outside" class="text-muted-foreground">· {{ t("turnChanges.outside") }}</span>
      <span v-if="incoming && own.length" class="text-muted-foreground">· {{ t("turnChanges.incoming", { count: incoming }) }}</span>
      <button type="button" class="ml-auto rounded border px-1.5 py-0.5 hover:bg-accent" @click="view">{{ t("turnChanges.view") }}</button>
    </div>
    <ul v-if="open" class="max-h-64 overflow-auto border-t px-2.5 py-1.5 font-mono">
      <li v-for="f in [...own, ...all.filter((x) => x.incoming)]" :key="f.path" class="flex items-center gap-2" :class="f.incoming && 'opacity-60'">
        <span class="min-w-0 truncate" :class="f.status === 'A' ? 'text-emerald-300' : f.status === 'D' ? 'text-red-300 line-through' : ''">{{ f.path }}</span>
        <span class="ml-auto shrink-0 tabular-nums text-muted-foreground">+{{ f.adds }} −{{ f.dels }}</span>
      </li>
      <li v-if="more" class="font-sans text-muted-foreground">{{ t("turnChanges.more", { count: more }) }}</li>
    </ul>
  </div>
</template>
