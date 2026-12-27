<script setup lang="ts">
import type { ReviewComment } from "@maalem/protocol";
import { Check, MessageSquarePlus, RotateCcw, X } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** One review comment and what can be done with it: under its line, or in the list of those whose line is gone. */
const props = defineProps<{ comment: ReviewComment; /** Its line moved since it was written. */ moved?: boolean; /** No line to sit under: say which one it was about. */ orphan?: boolean }>();
const { t } = useI18n();
const store = useMaalem();
const c = computed(() => props.comment);
const LOOK = {
  proposed: ["border-violet-500/40 bg-violet-500/10", "text-violet-400", "diffView.statusProposed"],
  open: ["border-amber-500/30 bg-amber-500/10", "text-amber-400", "diffView.statusOpen"],
  sent: ["border-sky-500/30 bg-sky-500/10", "text-sky-400", "diffView.statusSent"],
  resolved: ["border-border bg-muted/30 opacity-70", "text-muted-foreground", "diffView.statusResolved"],
} as const;
const look = computed(() => LOOK[c.value.status]);
const action = "flex shrink-0 items-center gap-1 self-start whitespace-nowrap rounded border px-1.5 py-0.5 text-[0.6875rem] hover:bg-accent";
</script>

<template>
  <div :class="cn('flex font-sans', orphan ? 'items-start gap-2 rounded border bg-muted/30 px-2 py-1.5 text-xs' : ['gap-2 border-y px-4 py-2 text-sm', look[0]])">
    <MessageSquarePlus v-if="!orphan" class="mt-0.5 size-4 shrink-0" :class="look[1]" />
    <div class="min-w-0 flex-1">
      <p v-if="orphan" class="truncate font-mono text-muted-foreground">{{ c.path }}:{{ c.line }} · {{ c.lineText.trim() }}</p>
      <p v-if="c.author" class="text-[0.6875rem] text-muted-foreground">{{ store.userName(c.author) }}</p>
      <p :class="cn('whitespace-pre-wrap break-words', orphan && 'text-sm')">{{ c.text }}</p>
      <!-- more about it, e.g. the turn a deleted line belongs to -->
      <slot />
      <p v-if="moved" class="mt-0.5 text-[0.6875rem] text-muted-foreground">{{ t("diffView.lineMoved", { line: c.line }) }}</p>
    </div>
    <Badge variant="outline" class="h-5 text-[0.625rem]">{{ t(look[2]) }}</Badge>
    <template v-if="c.status === 'proposed'">
      <button type="button" :class="cn(action, 'text-emerald-400')" :title="t('diffView.acceptTitle')" @click="store.setCommentStatus(c.id, 'open')"><Check class="size-3.5" /> {{ t("diffView.accept") }}</button>
      <button type="button" :class="cn(action, 'text-muted-foreground')" :title="t('diffView.dismissTitle')" @click="store.setCommentStatus(c.id, 'resolved')"><X class="size-3.5" /> {{ t("diffView.dismiss") }}</button>
    </template>
    <button v-else-if="c.status !== 'resolved'" type="button" class="text-muted-foreground hover:text-foreground" :title="t('diffView.markResolved')" @click="store.setCommentStatus(c.id, 'resolved')"><Check class="size-4" /></button>
    <button v-else type="button" class="text-muted-foreground hover:text-foreground" :title="t('diffView.reopen')" @click="store.setCommentStatus(c.id, 'open')"><RotateCcw class="size-4" /></button>
    <button type="button" class="text-muted-foreground hover:text-foreground" :title="t('diffView.remove')" @click="store.removeComment(c.id)"><X class="size-4" /></button>
  </div>
</template>
