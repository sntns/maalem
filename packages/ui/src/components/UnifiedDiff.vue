<script setup lang="ts">
import Counts from "./Counts.vue";
import HighlightedLine from "./HighlightedLine.vue";
import type { DiffFile, DiffLine } from "@/lib/diff";
import type { ThemedToken } from "@/lib/highlight";
import { cn } from "@/lib/utils";

/**
 * A patch as git or a forge gives it: one block per file, two columns of line numbers. For diffs of history, where there is
 * no file on disk to unfold from (the session's own changes are drawn by `DiffLines.vue`).
 */
defineProps<{ files: DiffFile[]; /** Syntax colours per path, once they arrived. */ tokens: (path: string) => (ThemedToken[] | null)[] | undefined }>();
const SIGN: Record<DiffLine["type"], string> = { add: "+", del: "-", ctx: " ", hunk: "", meta: "" };
</script>

<template>
  <div v-for="f in files" :key="f.path" class="mb-3">
    <div class="sticky top-0 z-10 flex gap-2 border-b bg-muted px-3 py-1"><span class="font-semibold">{{ f.path }}</span><Counts :adds="f.adds" :dels="f.dels" /></div>
    <template v-for="(l, i) in f.lines" :key="i">
      <div :class="cn('group flex', l.type === 'add' && 'bg-emerald-500/10', l.type === 'del' && 'bg-red-500/10', l.type === 'hunk' && 'bg-sky-500/10 text-sky-300', l.type === 'meta' && 'text-muted-foreground')">
        <span class="w-10 shrink-0 select-none px-1 text-right text-muted-foreground/60">{{ l.oldNo ?? "" }}</span>
        <span class="relative w-10 shrink-0 select-none px-1 text-right text-muted-foreground/60">{{ l.newNo ?? "" }}<slot name="gutter" :path="f.path" :line="l" /></span>
        <span class="w-4 shrink-0 select-none text-center">{{ SIGN[l.type] }}</span>
        <span class="min-w-0 flex-1 pr-4 whitespace-pre-wrap [overflow-wrap:anywhere]"><HighlightedLine :tokens="tokens(f.path)?.[i]" :text="l.text" /></span>
      </div>
      <slot name="after" :path="f.path" :line="l" />
    </template>
  </div>
</template>
