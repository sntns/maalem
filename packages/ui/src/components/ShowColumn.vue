<script setup lang="ts">
import { PanelLeftOpen } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { toggleNav } from "@/lib/activity";
import { TONE_CLASS, waitsAway } from "@/lib/attention";
import { modKey } from "@/lib/titlebar";
import { useMaalem } from "@/stores/maalem";

/** The way back to the hidden left column, at the start of whatever page is shown; a still dot says that something waits where one does not look. */
const store = useMaalem();
const { t } = useI18n();
const waits = computed(() => waitsAway(store.attention, store.elsewhere, store.view.kind === "session" ? (store.selectedId ?? undefined) : undefined));
const label = computed(() => [t("activityBar.showColumn", { mod: modKey }), waits.value && t("activityBar.waitsAway")].filter(Boolean).join(" · "));
</script>

<template>
  <button type="button" class="window-nav-show absolute z-20 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" :title="label" :aria-label="label" @click="toggleNav()">
    <PanelLeftOpen class="size-4" />
    <span v-if="waits" :class="TONE_CLASS.waiting.dot" class="absolute right-0.5 top-0.5 size-2 rounded-full" aria-hidden="true" />
  </button>
</template>
