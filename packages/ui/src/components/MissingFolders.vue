<script setup lang="ts">
import type { MissingFolder, SessionSummary } from "@maalem/protocol";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { shortHome } from "@/lib/history";
import { useMaalem } from "@/stores/maalem";

/** At the end of a session that can be read and not resumed: which of its folders are gone, and what to do about each. */
const props = defineProps<{ session: SessionSummary; missing: MissingFolder[] }>();
const store = useMaalem();
const { t } = useI18n();
const mine = computed(() => store.isAdmin || props.session.createdBy === store.me?.id);
const repos = computed(() => props.missing.some((f) => f.why === "repository"));
/** Nothing stands in the way: the folders are made again on the branches. */
const ready = computed(() => props.missing.every((f) => f.why === "worktree"));
const said = (f: MissingFolder) => t(`missingFolders.${f.why}`, { name: f.name, branch: f.branch, dir: shortHome(f.at ?? f.dir) });
// what is still missing is not written again in the conversation: the button answers
const tried = ref<"" | "trying" | "still">("");
function retry() {
  tried.value = "trying";
  store.resume();
  setTimeout(() => (tried.value = "still"), 1500); // by then the card is gone if it worked
}
</script>

<template>
  <section role="status" class="flex flex-col gap-2.5 rounded-xl border border-amber-500/40 px-4 py-3 text-[0.8125rem]">
    <h2 class="font-semibold">{{ t("missingFolders.title") }}</h2>
    <ul class="flex flex-col gap-1.5 text-muted-foreground"><li v-for="f in missing" :key="f.name" class="break-words">{{ said(f) }}</li></ul>
    <p v-if="ready" class="text-muted-foreground">{{ t("missingFolders.lost") }}</p>
    <p v-if="ready ? !mine : repos && !store.isAdmin" class="text-muted-foreground">{{ t(ready ? "missingFolders.askOwner" : "missingRepos.askAdmin") }}</p>
    <div class="flex flex-wrap gap-2">
      <Button v-if="ready && mine" size="sm" @click="store.remakeFolders(session.id)">{{ t("missingFolders.remake") }}</Button>
      <Button v-if="repos && store.isAdmin" size="sm" @click="store.showWorkspace('repos')">{{ t("missingRepos.fix") }}</Button>
      <Button v-if="!ready" size="sm" variant="outline" :disabled="tried === 'trying'" @click="retry">{{ t(tried === "trying" ? "machineAway.trying" : "missingFolders.retry") }}</Button>
      <span v-if="tried === 'still' && !ready" class="self-center text-muted-foreground">{{ t("missingFolders.still") }}</span>
    </div>
  </section>
</template>
