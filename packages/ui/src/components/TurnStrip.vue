<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { TONE_CLASS } from "@/lib/attention";
import { openTurn } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * The Review taken to the whole width: every turn of the session in a row (the numbered ones), a dot on those to read,
 * underlined those that touched the file last looked at (`touchedBy`, `turnsByFile`). A click goes to that turn.
 */
const props = defineProps<{ seq?: number; file?: string; touchedBy: Map<string, number[]> }>();
const { t } = useI18n();
const store = useMaalem();
const turns = computed(() => store.turns.filter((x) => x.n !== undefined));
const unread = computed(() => new Set(store.unseenTurns.map((x) => x.seq)));
// the turn shown stays in sight when the row is longer than the pane
const row = ref<HTMLElement>();
// scrolls the row only (scrollIntoView would also scroll the diff under it back to the top)
function keepInSight() {
  const el = row.value, chip = el?.querySelector<HTMLElement>("[aria-current]");
  if (!el || !chip) return;
  const a = el.getBoundingClientRect(), b = chip.getBoundingClientRect();
  if (b.left < a.left) el.scrollLeft -= a.left - b.left + 8;
  else if (b.right > a.right) el.scrollLeft += b.right - a.right + 8;
}
// after the frame: the pane may still be taking its width
watch(() => props.seq, () => nextTick(() => requestAnimationFrame(keepInSight)), { immediate: true });
// and again when the row changes width (the tree column comes in once the turn's diff has arrived)
let sized: ResizeObserver | undefined;
onMounted(() => {
  if (row.value && typeof ResizeObserver !== "undefined") (sized = new ResizeObserver(keepInSight)).observe(row.value);
});
onBeforeUnmount(() => sized?.disconnect());
// a turn that only brought files from main counts those, as its card does
const fileCount = (x: (typeof turns.value)[number]) => (x.files.filter((f) => !f.incoming).length || x.files.length) + x.more;
const touches = (n: number) => !!props.file && !!props.touchedBy.get(props.file)?.includes(n);
</script>

<template>
  <ul ref="row" class="relative flex shrink-0 items-center gap-1.5 overflow-x-auto border-b px-3 py-2 text-xs" :aria-label="t('turnStrip.label')">
    <li v-for="x in turns" :key="x.seq" class="shrink-0">
      <button
        type="button"
        :aria-current="x.seq === seq ? 'true' : undefined"
        :class="cn('relative flex min-w-24 flex-col rounded-md border px-2 py-1 text-left text-muted-foreground hover:bg-accent', x.seq === seq && 'border-foreground bg-accent text-foreground', touches(x.n!) && 'shadow-[inset_0_-2px_0] shadow-amber-400')"
        :title="touches(x.n!) ? t('turnStrip.touches', { file }) : undefined"
        @click="openTurn(x.seq)"
      >
        <span class="font-medium text-foreground">{{ t("reviewBar.turn", { n: x.n }) }}</span>
        <span class="tabular-nums">{{ t("turnStrip.files", { count: fileCount(x) }) }} · <span class="text-emerald-400">+{{ x.adds }}</span> <span class="text-red-400">−{{ x.dels }}</span></span>
        <span v-if="unread.has(x.seq)" :class="cn('absolute right-1.5 top-1.5 size-1.5 rounded-full', TONE_CLASS.working.dot)" aria-hidden="true" />
        <span v-if="unread.has(x.seq)" class="sr-only">{{ t("turnChanges.unread") }}</span>
      </button>
    </li>
  </ul>
</template>
