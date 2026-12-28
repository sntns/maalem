<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed, CircleDot, CirclePause, CircleX, ShieldQuestion } from "@lucide/vue";
import type { SessionSummary } from "@maalem/protocol";
import { computed } from "vue";
import { TONE_CLASS, atWork, awaited, stateSaid, stateTone } from "@/lib/attention";
import { cn } from "@/lib/utils";

/** A session's state as an icon (the words are the tooltip and the screen-reader label). */
const props = defineProps<{ session: Pick<SessionSummary, "state" | "ownTurn" | "background"> }>();

const ICON = { starting: CircleDashed, idle: CircleCheck, working: CircleDot, "waiting-approval": ShieldQuestion, suspended: CirclePause, failed: CircleAlert, closed: CircleX };
// colours from the tones the left column uses (lib/attention.ts); it never moves: only the transcript's working line does
const label = computed(() => stateSaid(props.session));
const icon = computed(() => ICON[props.session.state === "idle" && (atWork(props.session) || awaited(props.session).length) ? "working" : props.session.state]);
</script>

<template>
  <span class="inline-flex shrink-0 items-center" role="img" :title="label" :aria-label="label">
    <component :is="icon" :class="cn('size-4', TONE_CLASS[stateTone(session)].text, session.state === 'closed' && 'opacity-60')" />
  </span>
</template>
