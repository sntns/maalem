<script setup lang="ts">
import { Check, ChevronRight, FileDiff } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { openTurn, reviewedTurn } from "@/lib/sessionviews";
import type { TranscriptItem } from "@/lib/transcript";
import { turnFiles } from "@/lib/turns";
import { TONE_CLASS } from "@/lib/attention";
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
const view = () => openTurn(props.item.seq);
// the turn the Review shows: its card is outlined
const inReview = computed(() => reviewedTurn() === props.item.seq);
</script>

<template>
  <div :data-turn="item.seq" class="rounded-lg border text-xs" :class="[turn?.reviewable && unread ? 'border-sky-400/40 bg-sky-400/5' : item.outside ? 'bg-card/20 text-muted-foreground' : 'bg-card/40', inReview && 'ring-1 ring-foreground/30']">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5">
      <button type="button" class="flex min-w-0 items-center gap-1.5 text-left hover:text-foreground" :aria-expanded="open" :title="t('turnChanges.show')" @click="open = !open">
        <ChevronRight class="size-3.5 shrink-0 text-muted-foreground transition-transform" :class="open && 'rotate-90'" />
        <FileDiff class="size-3.5 shrink-0 text-muted-foreground" />
        <span v-if="turn?.n" class="font-medium">{{ t("turnChanges.turnNo", { n: turn.n }) }} ·</span>
        <span>{{ t("turnChanges.files", { count: counted.length + more }) }}</span>
        <span class="font-mono text-emerald-400">+{{ adds }}</span>
        <span class="font-mono text-red-400">−{{ dels }}</span>
      </button>
      <span v-if="inReview" class="sr-only">{{ t("turnChanges.inReview") }}</span>
      <span v-if="item.outside" class="text-muted-foreground">· {{ t("turnChanges.outside") }}</span>
      <span v-if="turn?.reviewable && unread" class="flex items-center gap-1" :class="TONE_CLASS.working.text"><span class="size-1.5 rounded-full" :class="TONE_CLASS.working.dot" />{{ t("turnChanges.unread") }}</span>
      <span v-else-if="turn?.reviewable" class="flex items-center gap-1 text-muted-foreground"><Check class="size-3" />{{ t("turnChanges.read") }}</span>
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
