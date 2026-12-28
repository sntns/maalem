<script setup lang="ts">
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import PageShell from "./PageShell.vue";
import PageTabs from "./PageTabs.vue";
import SelectMenu from "./SelectMenu.vue";
import { formatTag } from "@/i18n";
import { budgetState, foldUsage, groupUsage, weekStart, type UsageGroup, type UsageSource } from "@maalem/protocol";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { fmtTokens } from "@/lib/sessionmeta";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useMaalem } from "@/stores/maalem";

const store = useMaalem();
const { t } = useI18n();
const group = ref<UsageGroup>("session");
const period = ref<"week" | "all">("week");
const tabs = computed<{ key: UsageGroup; label: string }[]>(() => [
  { key: "session", label: t("usageView.sessions") },
  { key: "task", label: t("usageView.tasks") },
  { key: "person", label: t("usageView.people") },
  { key: "week", label: t("usageView.weeks") },
]);
const periods = computed(() => [{ value: "week", label: t("usageView.thisWeek") }, { value: "all", label: t("usageView.all") }]);

const usages = computed(() => store.wsSessions.map((s) => ({ s, u: foldUsage(store.events[s.id] ?? []) })));
const sources = computed<UsageSource[]>(() => usages.value.map(({ s, u }) => ({ id: s.id, title: s.title, ...(s.taskId ? { taskId: s.taskId } : {}), ...(s.createdBy ? { createdBy: s.createdBy } : {}), entries: u.entries })));
const currency = computed(() => usages.value.find((x) => x.u.cost > 0)?.u.currency ?? "USD");
const money = (n: number) => new Intl.NumberFormat(formatTag.value, { style: "currency", currency: currency.value, minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 3 : 2 }).format(n);
const since = computed(() => (period.value === "week" && group.value !== "week" ? weekStart(Date.now()) : 0));
const rows = computed(() => groupUsage(sources.value, group.value, since.value));
const total = computed(() => rows.value.reduce((n, r) => ({ cost: n.cost + r.cost, tokens: n.tokens + r.tokens.total, turns: n.turns + r.turns }), { cost: 0, tokens: 0, turns: 0 }));

const label = (key: string) => {
  if (group.value === "session") return store.sessionLabel(key) || key;
  if (group.value === "task") return key ? store.taskOf(key)?.title ?? key : t("usageView.noTask");
  if (group.value === "person") return key ? store.userName(key) : t("usageView.unknown");
  const d = new Date(Number(key));
  return t("usageView.weekOf", { date: d.toLocaleDateString(formatTag.value, { day: "numeric", month: "long", timeZone: "UTC" }) });
};
const share = (cost: number) => (total.value.cost > 0 ? Math.max(2, (cost / total.value.cost) * 100) : 0);

// budgets in force for this workspace (admins set them in the workspace settings)
const weekCost = computed(() => groupUsage(sources.value, "week").find((r) => Number(r.key) === weekStart(Date.now()))?.cost ?? 0);
const warnAt = computed(() => store.setting<number>("budget.warnAt") ?? 80);
const budgets = computed(() => [
  { label: t("usageView.thisWeekWorkspace"), used: weekCost.value, limit: store.setting<number>("budget.weekly.cost") ?? 0 },
  { label: t("usageView.bySession"), used: Math.max(0, ...usages.value.map((x) => x.u.cost)), limit: store.setting<number>("budget.session.cost") ?? 0, hint: t("usageView.mostExpensive") },
].filter((b) => b.limit > 0));
const mode = computed(() => store.setting<string>("budget.mode") ?? "stop");
const context = computed(() => `${store.workspace?.name ?? ""} · ${since.value ? `${t("usageView.thisWeek")}${t("page.colon")} ` : ""}${money(total.value.cost)}, ${t("usageView.tokens", { tokens: fmtTokens(total.value.tokens) })}, ${t("usageView.turns", { count: total.value.turns }, total.value.turns)}`);
</script>

<template>
  <PageShell :title="t('usageView.title')" :context="context">
    <template #tabs><PageTabs v-model="group" :tabs="tabs" :label="t('usageView.title')" /></template>

    <PageSection :title="t('usageView.spent')" :empty="rows.length ? undefined : t(since ? 'usageView.emptyWeek' : 'usageView.emptyWorkspace')">
      <template v-if="group !== 'week'" #action><SelectMenu class="w-36 rounded-lg text-[0.8125rem]" :label="t('usageView.period')" :model-value="period" :options="periods" @update:model-value="period = $event as typeof period" /></template>
      <div v-for="r in rows" :key="r.key" class="px-4 py-2.5">
        <div class="flex items-baseline gap-4 text-[0.84375rem]"><span class="min-w-0 flex-1 truncate">{{ label(r.key) }}</span><span class="shrink-0 tabular-nums">{{ money(r.cost) }}</span></div>
        <div class="mt-1.5 flex items-center gap-4"><div class="h-1 flex-1 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full bg-primary/60" :style="{ width: share(r.cost) + '%' }" /></div><span class="w-44 shrink-0 text-right text-[0.78125rem] tabular-nums text-muted-foreground">{{ t("usageView.tokens", { tokens: fmtTokens(r.tokens.total) }) }} · {{ t("usageView.turns", { count: r.turns }, r.turns) }}</span></div>
      </div>
    </PageSection>

    <PageSection :title="t('usageView.budgets')" :empty="budgets.length ? undefined : t('usageView.noBudget')" :hint="budgets.length ? `${t(mode === 'stop' ? 'usageView.modeStop' : 'usageView.modeWarn')}, ${t('usageView.alertAt', { pct: warnAt })}.` : undefined">
      <template #action><Button size="sm" variant="outline" @click="store.showWorkspace('budgets')">{{ t(store.isAdmin ? "usageView.setBudget" : "usageView.seeBudget") }}</Button></template>
      <PageRow v-for="b in budgets" :key="b.label" :label="b.label" :hint="b.hint">
        <div class="grid w-48 gap-1.5 text-right text-[0.8125rem] tabular-nums max-md:w-36">
          {{ money(b.used) }} / {{ money(b.limit) }}
          <div class="h-1 overflow-hidden rounded-full bg-muted"><div :class="cn('h-full', { ok: 'bg-emerald-500', warn: 'bg-amber-500', reached: 'bg-red-500', off: '' }[budgetState(b.used, b.limit, warnAt)])" :style="{ width: Math.min(100, (b.used / b.limit) * 100) + '%' }" /></div>
        </div>
      </PageRow>
    </PageSection>
  </PageShell>
</template>
