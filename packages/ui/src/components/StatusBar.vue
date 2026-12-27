<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { LockOpen } from "@lucide/vue";
import { useRoute } from "@/lib/useroute";
import { useMaalem } from "@/stores/maalem";

/** A thin bar under the page, like VS Code's remote indicator: shown only when the daemon is not on this machine, and says how it is reached. */
const { t } = useI18n();
const store = useMaalem();
const { route, label, tone, icon, detail } = useRoute();
</script>

<template>
  <footer class="flex h-6 shrink-0 items-center gap-3 border-t bg-muted/30 px-2 text-[0.6875rem] text-muted-foreground" role="status" :aria-label="t('statusBar.label')">
    <span class="flex min-w-0 items-center gap-1.5 font-medium" :class="tone" :title="detail">
      <component :is="icon" class="size-3 shrink-0" />
      <span class="truncate">{{ store.remoteName }}</span>
      <span class="shrink-0 font-normal opacity-80">· {{ label }}</span>
      <span v-if="route && !route.secure" class="flex shrink-0 items-center gap-0.5 font-normal text-amber-600 dark:text-amber-400"><LockOpen class="size-3" />{{ t("statusBar.insecure") }}</span>
    </span>
  </footer>
</template>
