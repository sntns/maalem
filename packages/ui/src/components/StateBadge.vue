<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed, CircleDot, CirclePause, CircleX, ShieldQuestion } from "@lucide/vue";
import type { SessionState } from "@maalem/protocol";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { TONE_CLASS, stateTone } from "@/lib/attention";
import { cn } from "@/lib/utils";

/** A session's state as an icon (the words are the tooltip and the screen-reader label). */
const props = defineProps<{ state: SessionState }>();

const { t } = useI18n();
const ICON = { starting: CircleDashed, idle: CircleCheck, working: CircleDot, "waiting-approval": ShieldQuestion, suspended: CirclePause, failed: CircleAlert, closed: CircleX };
// colours from the tones the left column uses (lib/attention.ts); it never moves: only the transcript's working line does
const label = computed(() => t(`stateBadge.${props.state}`));
const icon = computed(() => ICON[props.state]);
</script>

<template>
  <span class="inline-flex shrink-0 items-center" role="img" :title="label" :aria-label="label">
    <component :is="icon" :class="cn('size-4', TONE_CLASS[stateTone(state)].text, state === 'closed' && 'opacity-60')" />
  </span>
</template>
