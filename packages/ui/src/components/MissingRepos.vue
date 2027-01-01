<script setup lang="ts">
import { FolderX } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { useMaalem } from "@/stores/maalem";

/** Said once for the workspace, rather than by each of its sessions: repositories whose folder is not on this machine any more. */
const store = useMaalem();
const { t } = useI18n();
const gone = computed(() => store.wsRepos.filter((r) => r.missing));
</script>

<template>
  <div v-if="gone.length" role="status" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-500/40 px-4 py-3">
    <FolderX class="size-4 shrink-0 text-amber-300" aria-hidden="true" />
    <p class="min-w-0 flex-1 basis-60 text-[0.8125rem]">
      <b class="block font-semibold">{{ t("missingRepos.title", { names: gone.map((r) => r.name).join(", ") }, gone.length) }}</b>
      <span class="text-muted-foreground">{{ t(store.isAdmin ? "missingRepos.why" : "missingRepos.askAdmin") }}</span>
    </p>
    <Button v-if="store.isAdmin" size="sm" variant="outline" @click="store.showWorkspace('repos')">{{ t("missingRepos.fix") }}</Button>
  </div>
</template>
