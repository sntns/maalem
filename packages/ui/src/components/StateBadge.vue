<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed, CirclePause, CircleX, LoaderCircle, ShieldQuestion } from "@lucide/vue";
import type { SessionState } from "@maalem/protocol";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { TONE_CLASS, stateTone } from "@/lib/attention";
import { cn } from "@/lib/utils";

/** A session's state as an icon (the words are the tooltip and the screen-reader label). */
const props = defineProps<{ state: SessionState }>();

const { t } = useI18n();
const ICON = { starting: CircleDashed, idle: CircleCheck, working: LoaderCircle, "waiting-approval": ShieldQuestion, suspended: CirclePause, failed: CircleAlert, closed: CircleX };
// colours from the tones the rail uses (lib/attention.ts); the state only adds how the icon moves
const MOTION: Partial<Record<SessionState, string>> = { starting: "animate-pulse", working: "animate-spin", "waiting-approval": "animate-pulse", closed: "opacity-60" };
const label = computed(() => t(`stateBadge.${props.state}`));
const icon = computed(() => ICON[props.state]);
</script>

<template>
  <span class="inline-flex shrink-0 items-center" role="img" :title="label" :aria-label="label">
    <component :is="icon" :class="cn('size-4 motion-reduce:animate-none', TONE_CLASS[stateTone(state)].text, MOTION[state])" />
  </span>
</template>
