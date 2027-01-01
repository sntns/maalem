<script setup lang="ts">
import { Check, ChevronRight } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import Counts from "./Counts.vue";
import { openTurn, reviewedTurn } from "@/lib/sessionviews";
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

// the turn's number and whether this person read it (lib/turns.ts, read state from the log)
const turn = computed(() => store.turns.find((x) => x.seq === props.item.seq));
const unread = computed(() => store.unseenTurns.some((x) => x.seq === props.item.seq));
const toRead = computed(() => !!turn.value?.reviewable && unread.value);
const view = () => openTurn(props.item.seq);
// the turn the Review shows: its card is outlined
const inReview = computed(() => reviewedTurn() === props.item.seq);
</script>

<template>
  <div :data-turn="item.seq" class="@container rounded-xl border text-[0.8125rem]" :class="[item.outside && 'text-muted-foreground', inReview && 'border-foreground/40']">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
      <button type="button" class="group/files flex min-w-0 flex-wrap items-center gap-x-2 whitespace-nowrap text-left" :aria-expanded="open" :title="t('turnChanges.show')" @click="open = !open">
        <span v-if="turn?.n" class="font-semibold">{{ t("turnChanges.turnNo", { n: turn.n }) }}</span>
        <span class="text-muted-foreground group-hover/files:text-foreground">{{ t("turnChanges.files", { count: counted.length + more }) }}</span>
        <Counts :adds="adds" :dels="dels" />
        <ChevronRight class="hidden size-3.5 shrink-0 @md:block text-muted-foreground/60 transition-transform group-hover/files:text-foreground" :class="open && 'rotate-90'" />
      </button>
      <span v-if="inReview" class="sr-only">{{ t("turnChanges.inReview") }}</span>
      <span v-if="item.outside" class="text-muted-foreground">{{ t("turnChanges.outside") }}</span>
      <span v-if="incoming && own.length" class="text-muted-foreground">{{ t("turnChanges.incoming", { count: incoming }) }}</span>
      <button type="button" class="ml-auto flex shrink-0 items-center gap-1 hover:underline" :class="toRead ? 'font-medium text-sky-400' : 'text-muted-foreground hover:text-foreground'" @click="view"><Check v-if="turn?.reviewable && !unread" class="size-3.5" />{{ t(toRead ? "turnChanges.review" : turn?.reviewable ? "turnChanges.read" : "turnChanges.view") }}</button>
    </div>
    <ul v-if="open" class="max-h-64 overflow-auto border-t px-3.5 py-1.5 font-mono text-xs">
      <li v-for="f in [...own, ...all.filter((x) => x.incoming)]" :key="f.path" class="flex items-center gap-2" :class="f.incoming && 'opacity-60'">
        <span class="min-w-0 truncate" :class="f.status === 'A' ? 'text-emerald-300' : f.status === 'D' ? 'text-red-300 line-through' : ''">{{ f.path }}</span>
        <Counts class="ml-auto" :adds="f.adds" :dels="f.dels" />
      </li>
      <li v-if="more" class="font-sans text-muted-foreground">{{ t("turnChanges.more", { count: more }) }}</li>
    </ul>
  </div>
</template>
