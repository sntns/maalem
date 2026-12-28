<script setup lang="ts">
import type { ReviewCommit, ReviewScope } from "@maalem/protocol";
import { Bot, Check, ChevronLeft, ChevronRight, Eye, EyeOff, GitCommitHorizontal, GitCompareArrows, MoreHorizontal } from "@lucide/vue";
import { computed, type Component } from "vue";
import { useI18n } from "vue-i18n";
import PaneControls from "./PaneControls.vue";
import { formatTag } from "@/i18n";
import { TONE_CLASS } from "@/lib/attention";
import { openMenuUnder, type MenuItem } from "@/lib/contextmenu";
import { isMobile } from "@/lib/mobile";
import { openTurn } from "@/lib/sessionviews";
import { turnNav } from "@/lib/turns";
import { useMaalem } from "@/stores/maalem";

/**
 * The Review's line, the first of the pane: which turn, and moving from one to the next as they are read; what else it can
 * show (not on main yet, since the start), the commits and an agent's review are in its "⋯"; then the pane's buttons (a phone's page
 * has its own).
 */
const props = defineProps<{ scope: ReviewScope; seq?: number; commits: ReviewCommit[]; canReview: boolean; reviewing: boolean }>();
const emit = defineEmits<{ commits: []; review: [] }>();
const { t } = useI18n();
const store = useMaalem();

const unread = computed(() => new Set(store.unseenTurns.map((x) => x.seq)));
const nav = computed(() => turnNav(store.turns, props.seq, unread.value));
const turn = computed(() => nav.value.current);
const isUnread = computed(() => !!turn.value && unread.value.has(turn.value.seq));
// the time; the date too when it was not today
const when = computed(() => {
  if (!turn.value) return "";
  const d = new Date(turn.value.ts);
  const today = d.toDateString() === new Date().toDateString();
  return today ? d.toLocaleTimeString(formatTag.value, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString(formatTag.value, { dateStyle: "short", timeStyle: "short" });
});

/** Reading on: this turn is read, then the next one to read. */
function readNext() {
  if (isUnread.value) store.markTurnsSeen([turn.value!.seq], true);
  if (nav.value.nextUnread !== undefined) openTurn(nav.value.nextUnread);
}
/** › reads this turn too (‹ does not): going past a turn is having read it. */
function go(seq: number | undefined, forward: boolean) {
  if (seq === undefined) return;
  if (forward && isUnread.value) store.markTurnsSeen([turn.value!.seq], true);
  openTurn(seq);
}
const allRead = computed(() => !isUnread.value && nav.value.nextUnread === undefined);

const SCOPES: { scope: ReviewScope; key: string; icon: Component }[] = [
  { scope: "turn", key: "reviewBar.byTurn", icon: GitCompareArrows },
  { scope: "pending", key: "reviewBar.pending", icon: GitCommitHorizontal },
  { scope: "all", key: "reviewBar.all", icon: GitCommitHorizontal },
];
function more(e: MouseEvent) {
  const items: (MenuItem | false)[] = [
    // turn by turn: on the turn shown when there is one, else where the review opens; not offered without turns
    ...SCOPES.filter((s) => s.scope !== "turn" || nav.value.total > 0).map((s) => ({
      label: t(s.key),
      icon: props.scope === s.scope ? Check : s.icon,
      action: () => (s.scope !== "turn" ? store.setReviewScope({ scope: s.scope }) : props.scope === "turn" ? undefined : openTurn(store.unseenTurns[0]?.seq ?? store.turns.filter((x) => x.n !== undefined).at(-1)?.seq)),
    })),
    { separator: true },
    unread.value.size > 0 && { label: t("reviewBar.readAll", { count: unread.value.size }), icon: Eye, action: () => store.markTurnsSeen([...unread.value], true) },
    !!turn.value?.reviewable && !isUnread.value && { label: t("reviewBar.readAgain"), icon: EyeOff, action: () => store.markTurnsSeen([turn.value!.seq], false) },
    { separator: true },
    props.commits.length > 0 && { label: t("reviewBar.commits", { count: props.commits.length }), icon: GitCommitHorizontal, action: () => emit("commits") },
    !store.selected?.reviewOf && { label: props.reviewing ? t("diffView.reviewRunning") : t("diffView.reviewByAgent"), icon: Bot, disabled: !props.canReview, ...(props.canReview ? {} : { hint: props.reviewing ? t("diffView.reviewRunningTitle") : t("reviewBar.reviewWhenIdle") }), action: () => emit("review") },
  ];
  openMenuUnder(e, items);
}
</script>

<template>
  <div class="flex h-11 shrink-0 items-center gap-2 border-b pl-4 pr-2 text-[0.8125rem] text-muted-foreground">
    <template v-if="scope === 'turn' && turn">
      <button type="button" class="rounded border p-0.5 hover:bg-accent disabled:opacity-30" :disabled="nav.prev === undefined" :title="t('reviewBar.prev')" :aria-label="t('reviewBar.prev')" @click="go(nav.prev, false)"><ChevronLeft class="size-4" /></button>
      <span class="truncate tabular-nums" aria-live="polite">
        <template v-if="turn.n"><b class="font-medium text-foreground">{{ t("reviewBar.turn", { n: turn.n }) }}</b> {{ t("reviewBar.of", { total: nav.total }) }}</template>
        <template v-else>{{ t("reviewBar.outside") }}</template>
        · {{ when }}
        <span v-if="isUnread" :class="TONE_CLASS.working.text"> · {{ t("turnChanges.unread") }}</span>
      </span>
      <button type="button" class="rounded border p-0.5 hover:bg-accent disabled:opacity-30" :disabled="nav.next === undefined" :title="t('reviewBar.next')" :aria-label="t('reviewBar.next')" @click="go(nav.next, true)"><ChevronRight class="size-4" /></button>
    </template>
    <span v-else class="truncate font-medium text-foreground">{{ t(scope === "all" ? "reviewBar.all" : scope === "pending" ? "reviewBar.pending" : "reviewBar.byTurn") }}</span>
    <div class="ml-auto flex shrink-0 items-center gap-1">
      <button v-if="scope === 'turn' && turn" type="button" class="mr-1 h-7 rounded-md bg-foreground px-2.5 font-medium text-background hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground" :disabled="allRead" @click="readNext">{{ allRead ? t("reviewBar.allRead") : nav.nextUnread === undefined ? t("reviewBar.read") : t("reviewBar.readNext") }}</button>
      <button type="button" class="rounded-md p-1.5 hover:bg-accent" :title="t('reviewBar.more')" :aria-label="t('reviewBar.more')" @click="more"><MoreHorizontal class="size-4" /></button>
      <PaneControls v-if="!isMobile" class="-ml-0.5" />
    </div>
  </div>
</template>
