<script setup lang="ts">
import { ChevronRight, X } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import ToolRow from "./ToolRow.vue";
import { cn } from "@/lib/utils";
import { groupLine, type ToolItem } from "@/lib/toolview";

/** Consecutive actions of the agent as one line, what they did and how many. Folded, the ones that failed stay in sight, and the one running. */
const props = defineProps<{ tools: ToolItem[]; roots: string[]; live: boolean }>();
const { t } = useI18n();
const failed = computed(() => props.tools.filter((x) => x.status === "failed"));
const running = computed(() => (props.live ? props.tools.filter((x) => x.status === "in_progress" || x.status === "pending") : []));
const open = ref(false);
const line = computed(() => groupLine(props.tools));
const shown = computed(() => (open.value ? props.tools : props.tools.filter((x) => failed.value.includes(x) || running.value.includes(x))));
</script>

<template>
  <ToolRow v-if="tools.length === 1" class="-ml-1.5" :tool="tools[0]!" :roots="roots" />
  <div v-else class="-ml-1.5">
    <button type="button" class="flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left text-[0.8125rem] text-muted-foreground hover:bg-accent/50" :aria-expanded="open" :title="line.text" @click="open = !open">
      <ChevronRight :class="cn('size-3 shrink-0 transition-transform', open && 'rotate-90')" />
      <span class="min-w-0 truncate">{{ line.text }}</span>
      <span v-if="line.actions" class="shrink-0 tabular-nums">· {{ t("toolView.actions", { count: line.actions }, line.actions) }}</span>
      <span v-if="failed.length" class="flex shrink-0 items-center gap-1 text-red-400"><X class="size-3.5" />{{ t("toolView.failed", { count: failed.length }, failed.length) }}</span>
    </button>
    <div v-if="shown.length" class="ml-2.5 border-l pl-2">
      <ToolRow v-for="x in shown" :key="x.key" :tool="x" :roots="roots" />
    </div>
  </div>
</template>
