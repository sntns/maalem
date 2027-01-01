<script setup lang="ts">
import type { CheckResult } from "@maalem/protocol";
import { CircleCheck, CircleX, CircleDashed, Play, Send, TimerOff, TriangleAlert } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { checkFailurePrompt } from "@/lib/checkfailure";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

const { t } = useI18n();
const store = useMaalem();
const rows = computed(() =>
  store.wsChecks.map((def) => ({ def, results: store.checkResults.filter((r) => r.checkId === def.id) })),
);
/** One gesture from a red check to the agent: it goes out now, or waits its turn in the queue. */
const sent = ref(new Set<string>());
function sendBack(r: CheckResult) {
  store.prompt(checkFailurePrompt(r));
  sent.value = new Set([...sent.value, r.runId]);
}
const busy = computed(() => store.checkResults.some((r) => r.status === "running"));
const seconds = (r: CheckResult) => (r.durationMs === undefined ? "" : r.durationMs < 1000 ? `${r.durationMs} ms` : `${(r.durationMs / 1000).toFixed(1)} s`);
</script>

<template>
  <!-- the session's Checks tab: what each command of the workspace found, and the way to send a failure back -->
  <section :aria-label="t('checks.title')">
    <div v-if="store.wsChecks.length" class="mb-3 flex min-h-8 items-center gap-3">
      <p v-if="store.requireChecks" class="min-w-0 flex-1 text-[0.8125rem] text-muted-foreground">{{ t("checks.requiredTitle") }}</p>
      <Button class="ml-auto" size="sm" variant="outline" :disabled="busy || !store.selectedId" @click="store.runChecks()"><Play class="size-3.5" /> {{ t("checks.runAll") }}</Button>
    </div>
    <p v-else class="rounded-xl border px-4 py-4 text-[0.8125rem] text-muted-foreground">{{ t("checks.noneYet") }} <button v-if="store.isAdmin" type="button" class="underline underline-offset-2 hover:text-foreground" @click="store.showWorkspace('checks')">{{ t("checks.add") }}</button></p>
    <ul v-if="rows.length" class="divide-y divide-border/80 rounded-xl border bg-card">
      <li v-for="row in rows" :key="row.def.id" class="px-4 py-2.5 text-[0.8125rem]">
        <div class="flex items-center gap-2">
          <span class="font-medium">{{ row.def.name }}</span>
          <code class="truncate text-[0.6875rem] text-muted-foreground">{{ row.def.command }}</code>
          <Button size="sm" variant="ghost" class="-mr-2 ml-auto h-6 px-2" :disabled="busy || !store.selectedId" :title="t('checks.runOne')" @click="store.runChecks(row.def.id)"><Play class="size-3" /></Button>
        </div>
        <p v-if="!row.results.length" class="text-xs text-muted-foreground">{{ t("checks.never") }}</p>
        <details v-for="r in row.results" :key="r.runId" class="mt-0.5">
          <summary class="flex cursor-pointer items-center gap-1.5 text-xs">
            <CircleDashed v-if="r.status === 'running'" class="size-3.5 text-sky-400" />
            <CircleCheck v-else-if="r.status === 'passed'" class="size-3.5 text-emerald-400" />
            <TimerOff v-else-if="r.status === 'timeout'" class="size-3.5 text-red-400" />
            <CircleX v-else class="size-3.5 text-red-400" />
            <span :class="cn(r.status === 'passed' ? 'text-emerald-300' : r.status === 'running' ? 'text-sky-300' : 'text-red-300')">{{ t(`checks.${r.status}`) }}</span>
            <span v-if="store.wsRepos.length > 1 || store.selected?.mounts.length! > 1" class="text-muted-foreground">· {{ r.mount }}</span>
            <span class="text-muted-foreground">{{ seconds(r) }}</span>
            <span v-if="r.stale" class="flex items-center gap-1 text-amber-300" :title="t('checks.staleTitle')"><TriangleAlert class="size-3" /> {{ t("checks.stale") }}</span>
            <span v-if="r.by" class="text-muted-foreground">· {{ store.userName(r.by) }}</span>
          </summary>
          <pre v-if="r.output" class="mt-1 max-h-60 overflow-auto rounded bg-background/60 p-2 font-mono text-[0.6875rem] leading-4">{{ r.output }}</pre>
        </details>
        <!-- outside the fold: one tap from the red line, without opening its output -->
        <div v-for="r in row.results.filter((r) => (r.status === 'failed' || r.status === 'timeout') && !r.stale)" :key="`back-${r.runId}`" class="mt-2">
          <Button size="sm" variant="outline" class="h-7" :disabled="sent.has(r.runId)" @click="sendBack(r)">
            <Send class="size-3.5" /> {{ sent.has(r.runId) ? t("checks.sent") : t("checks.sendBack") }}<span v-if="row.results.length > 1" class="text-muted-foreground">· {{ r.mount }}</span>
          </Button>
        </div>
      </li>
    </ul>
  </section>
</template>
