<script setup lang="ts">
import type { CiState } from "@maalem/protocol";
import { CircleCheck, CircleDashed, CircleDot, CircleMinus, CircleX } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { cn } from "@/lib/utils";

/** The state of a job or a step, in one still sign. */
defineProps<{ state: CiState | "none" }>();
const { t } = useI18n();
const ICON = { failed: CircleX, running: CircleDot, queued: CircleDashed, passed: CircleCheck, skipped: CircleMinus, none: CircleMinus };
const TONE = { failed: "text-red-400", running: "text-sky-400", queued: "text-muted-foreground/60", passed: "text-emerald-400", skipped: "text-muted-foreground/60", none: "text-muted-foreground/60" };
</script>

<template><component :is="ICON[state]" :class="cn('size-4 shrink-0', TONE[state])" role="img" :aria-label="t(`ci.state.${state}`)" /></template>
