<script setup lang="ts">
import type { HandoffInfo } from "@maalem/protocol";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { mergeAsked } from "@/lib/requests";
import { useMaalem } from "@/stores/maalem";

/** The two answers to a request that waits: what an agent wants to do, or a merge Maalem asks about. The daemon says who may give them. */
const props = defineProps<{ request: HandoffInfo }>();
const store = useMaalem();
const { t } = useI18n();
const yes = computed(() => t(mergeAsked(props.request) ? "requests.yes" : "handoff.approve"));
</script>

<template>
  <span class="flex shrink-0 gap-2">
    <Button size="sm" variant="outline" @click="store.decideHandoff(request.id, 'reject')">{{ t(mergeAsked(request) ? "requests.no" : "handoff.refuse") }}</Button>
    <Button size="sm" @click="store.decideHandoff(request.id, 'approve')">{{ yes }}</Button>
  </span>
</template>
