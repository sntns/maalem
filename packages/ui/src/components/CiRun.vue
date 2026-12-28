<script setup lang="ts">
import type { CiJob, CiRun } from "@maalem/protocol";
import { ChevronDown, ExternalLink } from "@lucide/vue";
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import CiFailure from "./CiFailure.vue";
import CiIcon from "./CiIcon.vue";
import { Button } from "@/components/ui/button";
import { CI_BAR, CI_TONE, ciCounts, ciPrompt, failedJobs, progressOf, runEvery, spanOfJob, stepName, stepsShown, type CiTarget } from "@/lib/ci";
import { useClock } from "@/lib/clock";
import { ago } from "@/lib/sessionmeta";
import { TAB_TONE } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * What the forge runs for one pull request or branch, as it goes: each job with its steps, a failed one open on what it says and the
 * end of what it wrote. `session`: whose agent a failure can be sent to. Asked for again while it is on screen.
 */
const props = defineProps<{ target: CiTarget; session?: string }>();
const emit = defineEmits<{ /** Its forge has nothing to say of it. */ untold: [] }>();
const { t } = useI18n();
const store = useMaalem();
const editor = useEditor();
const run = ref<CiRun>();
const error = ref("");
const now = useClock(1000);

let at = 0, asking = "", hidden = false;
const key = computed(() => JSON.stringify(props.target));
async function look() {
  const of = key.value;
  if (asking === of) return;
  asking = of;
  at = Date.now();
  const got = await store.ciRun(props.target);
  if (asking === of) asking = "";
  if (of !== key.value) return; // another one is shown by now
  error.value = got.error ?? "";
  if (!got.run && !run.value) emit("untold");
  if (!got.run) return; // what was known stays when the forge does not answer
  run.value = got.run;
  // the log of a job that just ended comes a moment later
  for (const j of failedJobs(got.run)) if (logs[j.id]?.error) void readLog(j);
}
watch(key, () => { run.value = undefined; error.value = ""; closed.clear(); opened.clear(); for (const k of Object.keys(logs)) delete logs[k]; void look(); });
const tick = () => void (!hidden && store.connected && document.visibilityState === "visible" && Date.now() - at >= runEvery(run.value) && look());
let timer: ReturnType<typeof setInterval>;
onMounted(() => { void look(); timer = setInterval(tick, 2000); });
onBeforeUnmount(() => clearInterval(timer));
onDeactivated(() => (hidden = true));
onActivated(() => { hidden = false; tick(); });

// ---- what is open: the jobs that failed or work, unless the person says otherwise
const opened = reactive(new Set<string>()), closed = reactive(new Set<string>());
const isOpen = (j: CiJob) => (opened.has(j.id) ? true : closed.has(j.id) ? false : j.state === "failed" || j.state === "running");
function toggle(j: CiJob) {
  const open = isOpen(j);
  (open ? opened : closed).delete(j.id);
  (open ? closed : opened).add(j.id);
}
const steps = (j: CiJob) => stepsShown(j.steps ?? []);

// ---- the log of a failed step, read once
const logs = reactive<Record<string, { text?: string; error?: string }>>({});
const failedStep = (j: CiJob) => j.steps?.find((s) => s.state === "failed")?.name;
async function readLog(j: CiJob) {
  const of = key.value, id = j.id;
  logs[id] ??= {};
  const got = await store.ciLog(props.target, id, failedStep(j));
  if (of === key.value) logs[id] = got;
}
watch(() => (run.value ? failedJobs(run.value).filter((j) => j.log && isOpen(j) && !logs[j.id]) : []), (list) => list.forEach((j) => void readLog(j)), { immediate: true });

// ---- what can be done about a failure
const red = computed(() => (run.value ? failedJobs(run.value) : []));
const still = computed(() => !!run.value?.jobs.some((j) => j.state === "running" || j.state === "queued"));
const sent = ref(""), again = ref("");
const mark = computed(() => `${run.value?.sha}:${red.value.map((j) => j.id).join()}`);
async function send() {
  const r = run.value;
  if (!r || props.session !== store.selectedId) return;
  sent.value = mark.value;
  await Promise.all(red.value.filter((j) => j.log && !logs[j.id]).map(readLog));
  if (props.session === store.selectedId) store.prompt(ciPrompt(r, Object.fromEntries(Object.entries(logs).map(([id, l]) => [id, l.text ?? ""]))));
}
async function rerun() {
  again.value = mark.value;
  const got = await store.rerunCi(props.target);
  if (got.error) { again.value = ""; error.value = got.error; return; }
  at = Date.now() - 45_000 + 3000; // the forge takes a moment to start again
}
const forgeOf = (url: string) => { try { return new URL(url).hostname; } catch { return url; } };
const openNote = (path: string, line?: number) => props.session && editor.openSessionFile(props.session, path, line);
</script>

<template>
  <section :aria-label="t('ci.title')">
    <p v-if="!run" class="text-[0.8125rem] text-muted-foreground">{{ error || t("ci.reading") }}</p>
    <template v-else>
      <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
        <h3 class="min-w-0 flex-1 basis-60 text-[0.9375rem] leading-snug"><b v-if="run.number" class="mr-1.5 font-semibold">#{{ run.number }}</b>{{ run.title }}</h3>
        <div v-if="red.length" class="flex shrink-0 gap-2">
          <Button v-if="store.isAdmin" size="sm" variant="outline" :disabled="still || again === mark" :title="still ? t('ci.rerunLater') : ''" @click="rerun">{{ again === mark ? t("ci.rerunning") : t("ci.rerun") }}</Button>
          <Button v-if="session" size="sm" :disabled="sent === mark" @click="send">{{ sent === mark ? t("checks.sent") : t("ci.send") }}</Button>
        </div>
      </div>
      <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted-foreground">
        <span class="min-w-0 truncate font-mono text-xs">{{ run.branch }}<template v-if="run.base"> → {{ run.base }}</template></span>
        <span class="font-mono text-xs">{{ run.sha.slice(0, 7) }}</span>
        <span v-if="run.conflict" class="text-red-400">{{ t("pulls.conflict") }}</span>
        <span v-if="ago(run.at, now)">{{ ago(run.at, now) }}</span>
        <a v-if="run.url" :href="run.url" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-foreground underline-offset-2 hover:underline">{{ t("ci.onForge", { forge: forgeOf(run.url) }) }}<ExternalLink class="size-3" /></a>
      </p>
      <p v-if="error" class="mt-2 text-[0.8125rem] text-amber-300">{{ error }}</p>

      <p v-if="!run.jobs.length" class="mt-3 rounded-xl border bg-card px-4 py-3 text-[0.8125rem] text-muted-foreground">{{ t("ci.none") }}</p>
      <template v-else>
        <p class="mt-3 flex flex-wrap gap-x-3 text-[0.8125rem] font-medium"><span v-for="c in ciCounts(run)" :key="c.state" :class="TAB_TONE[CI_TONE[c.state]]">{{ c.text }}</span></p>
        <div class="mt-1.5 flex gap-1" aria-hidden="true"><span v-for="j in run.jobs" :key="j.id" :class="cn('h-1 flex-1 rounded-full', CI_BAR[j.state])" /></div>

        <div v-for="j in run.jobs" :key="j.id" class="mt-3 overflow-hidden rounded-xl border bg-card">
          <component :is="j.steps?.length || j.notes?.length ? 'button' : 'div'" class="flex min-h-11 w-full items-center gap-2.5 px-4 py-2 text-left text-[0.8125rem]" v-bind="j.steps?.length || j.notes?.length ? { type: 'button', 'aria-expanded': isOpen(j) } : {}" @click="toggle(j)">
            <CiIcon :state="j.state" />
            <span class="min-w-0 truncate"><b class="font-semibold">{{ j.name }}</b><span v-if="j.workflow" class="ml-2 text-muted-foreground">{{ j.workflow }}</span></span>
            <span class="ml-auto shrink-0 tabular-nums text-muted-foreground"><template v-if="progressOf(j)">{{ t("ci.stepShort", progressOf(j)!) }}, </template>{{ j.state === "queued" || j.state === "skipped" ? t(`ci.state.${j.state}`) : spanOfJob(j, now) }}</span>
            <ChevronDown v-if="j.steps?.length || j.notes?.length" :class="cn('size-3.5 shrink-0 text-muted-foreground transition-transform', isOpen(j) && 'rotate-180')" />
          </component>
          <div v-if="isOpen(j) && (j.steps?.length || j.notes?.length)" class="pb-3 pl-10 pr-4 max-md:pl-4">
            <template v-for="(s, i) in steps(j)" :key="i">
              <div class="flex min-h-7 items-center gap-2.5 text-[0.8125rem]">
                <CiIcon :state="s.state" class="size-3.5" />
                <span :class="cn('min-w-0 truncate', (s.state === 'failed' || s.state === 'running') && 'font-semibold', (s.state === 'queued' || s.state === 'skipped') && 'text-muted-foreground')" :title="s.name">{{ stepName(s.name) }}</span>
                <span class="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{{ s.state === "queued" || s.state === "skipped" ? t("ci.notRun") : spanOfJob(s, now) }}</span>
              </div>
              <CiFailure v-if="j.state === 'failed' && s.state === 'failed' && s.name === failedStep(j)" class="ml-6 max-md:ml-0" :job="j" :log="logs[j.id]" :files="!!session" @file="openNote" />
            </template>
            <CiFailure v-if="j.state === 'failed' && !failedStep(j)" :job="j" :log="logs[j.id]" :files="!!session" @file="openNote" />
          </div>
        </div>
      </template>
    </template>
  </section>
</template>
