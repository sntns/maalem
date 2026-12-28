<script setup lang="ts">
import type { CiRepo, CiRun as Run } from "@maalem/protocol";
import { ChevronRight } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import CiIcon from "./CiIcon.vue";
import CiRun from "./CiRun.vue";
import PageSection from "./PageSection.vue";
import PageShell from "./PageShell.vue";
import { CI_BAR, CI_TONE, ciSaid } from "@/lib/ci";
import { useClock } from "@/lib/clock";
import { isMobile } from "@/lib/mobile";
import { ago } from "@/lib/sessionmeta";
import { TAB_TONE } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** What the forges run for the workspace: each repository's open pull requests, whoever opened them, and its main branch; one of them in full. */
const store = useMaalem();
const { t } = useI18n();
const now = useClock(30_000);
const shown = computed(() => {
  const v = store.view;
  return v.kind === "ci" && v.repo && store.wsRepos.some((r) => r.id === v.repo) ? { repo: v.repo, ...(v.number ? { number: v.number } : {}) } : undefined;
});
/** The session that opened it: a failure is its agent's to fix. */
const sessionOf = (url: string | undefined) => (url ? store.wsSessions.find((s) => s.pullRequests?.some((p) => p.url === url)) : undefined);
const open = (r: CiRepo, x: Run) => (store.view = { kind: "ci", repo: r.repos[0]!, ...(x.number ? { number: x.number } : {}) });
const names = (r: CiRepo) => r.repos.map((id) => store.wsRepos.find((x) => x.id === id)?.name ?? id).join(", ");
const shownRun = computed(() => store.ciRepos?.find((r) => r.repos.includes(shown.value?.repo ?? ""))?.runs.find((x) => x.number === shown.value?.number));
const owner = computed(() => sessionOf(shownRun.value?.url));
</script>

<template>
  <PageShell v-if="shown" :title="isMobile ? undefined : store.wsRepos.find((r) => r.id === shown!.repo)?.name" :back="isMobile ? false : () => (store.view = { kind: 'ci' })">
    <template v-if="owner" #actions><button type="button" class="text-[0.8125rem] underline underline-offset-2" @click="store.select(owner.id)">{{ t("ci.openSession", { title: owner.title }) }}</button></template>
    <CiRun class="mt-4" :target="shown" />
  </PageShell>
  <div v-else class="w-full max-w-[90rem] px-4 pb-10 md:px-5">
    <p v-if="!store.ciRepos" class="mt-5 text-[0.8125rem] text-muted-foreground">{{ t("ci.reading") }}</p>
    <p v-else-if="!store.ciRepos.length" class="mt-5 text-[0.8125rem] text-muted-foreground">{{ t("ci.noForge") }}</p>
    <PageSection v-for="r in store.ciRepos" :key="r.name" class="mt-5" :title="names(r)" :empty="r.error || (r.runs.length ? undefined : t('ci.none'))">
      <template #action><span class="text-xs text-muted-foreground">{{ r.name }}</span></template>
      <button v-for="x in r.runs" :key="x.number ?? x.branch" type="button" class="flex min-h-[3.25rem] w-full items-center gap-x-4 gap-y-1 px-4 py-2 text-left text-[0.8125rem] hover:bg-accent/50 max-md:flex-wrap" @click="open(r, x)">
        <CiIcon :state="x.state" />
        <span class="min-w-0 flex-1 max-md:basis-[80%]">
          <span class="block truncate font-semibold">{{ x.number ? `#${x.number} ${x.title}` : x.branch }}</span>
          <span class="block truncate text-xs text-muted-foreground">{{ x.number ? x.branch : x.title }}<template v-if="x.author && !sessionOf(x.url)">, {{ x.author }}</template></span>
        </span>
        <span v-if="r.runs.some((y) => sessionOf(y.url))" class="w-44 truncate max-md:hidden">{{ sessionOf(x.url)?.title }}</span>
        <span class="flex w-32 shrink-0 gap-1 max-md:ml-8 max-md:w-20" aria-hidden="true"><span v-for="j in x.jobs.slice(0, 12)" :key="j.id" :class="cn('h-1 max-w-6 flex-1 rounded-full', CI_BAR[j.state])" /></span>
        <span :class="cn('w-56 truncate max-md:w-auto max-md:flex-1', TAB_TONE[x.conflict && x.state !== 'failed' ? 'bad' : CI_TONE[x.state]])">{{ x.conflict && x.state !== "failed" ? t("ci.conflict") : ciSaid(x) }}</span>
        <span class="w-28 shrink-0 text-right text-xs text-muted-foreground max-md:hidden">{{ ago(x.at, now) || t("ci.justNow") }}</span>
        <ChevronRight class="size-3.5 shrink-0 text-muted-foreground max-md:hidden" />
      </button>
      <p v-if="r.more" class="px-4 py-2.5 text-xs text-muted-foreground">{{ t("ci.more", { count: r.more }, r.more) }}</p>
    </PageSection>
  </div>
</template>
