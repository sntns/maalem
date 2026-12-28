<script setup lang="ts">
import PageShell from "./PageShell.vue";
import { formatTag } from "@/i18n";
import { auditMarkdown, foldAudit, type AuditCategory } from "@maalem/protocol";
import { useI18n } from "vue-i18n";
import { Copy, Download } from "@lucide/vue";
import { computed } from "vue";
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { auditSentence } from "@/lib/auditsentence";
import { useMaalem } from "@/stores/maalem";

const { t } = useI18n();
const store = useMaalem();
const scope = computed(() => (store.view.kind === "audit" ? store.view.scope : { session: store.selectedId ?? "" }));
const sessions = computed(() => ("task" in scope.value ? store.sessions.filter((s) => s.taskId === (scope.value as { task: string }).task) : store.sessions.filter((s) => s.id === (scope.value as { session: string }).session)));
const heading = computed(() => ("task" in scope.value ? t("auditView.task", { title: store.taskOf((scope.value as { task: string }).task)?.title ?? "" }) : t("auditView.session", { title: sessions.value[0]?.title ?? "" })));
const sections = computed(() => sessions.value.map((s) => ({ title: s.title, entries: foldAudit(store.events[s.id] ?? [], (id) => store.userName(id)) })));

const markdown = computed(() => auditMarkdown(heading.value, sections.value, { text: auditSentence, labels: { heading: (title) => t("auditView.mdHeading", { title }), generated: (when) => t("auditView.mdGenerated", { when }), none: t("auditView.empty") } }));

const DOT: Record<AuditCategory, string> = { prompt: "bg-sky-400", approval: "bg-amber-400", review: "bg-violet-400", check: "bg-emerald-400", delivery: "bg-pink-400", coordination: "bg-cyan-400", agent: "bg-muted-foreground" };
const when = (ts: number) => new Date(ts).toLocaleString(formatTag.value, { dateStyle: "short", timeStyle: "medium" });

function download() {
  const url = URL.createObjectURL(new Blob([markdown.value], { type: "text/markdown;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${t("auditView.file")}-${heading.value.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase().replace(/^-|-$/g, "")}.md` });
  a.click();
  URL.revokeObjectURL(url);
}
const copy = () => navigator.clipboard.writeText(markdown.value).then(() => toast.success(t("auditView.copied")), () => toast.error(t("auditView.copyFailed")));
const back = () => (store.view = "task" in scope.value ? { kind: "task", id: (scope.value as { task: string }).task } : { kind: "session" });
</script>

<template>
  <PageShell :back="back" :title="t('auditView.title', { heading })">
    <template #actions>
      <Button size="sm" variant="outline" @click="copy"><Copy class="size-4" /> {{ t("auditView.copy") }}</Button>
      <Button size="sm" variant="outline" @click="download"><Download class="size-4" /> {{ t("auditView.export") }}</Button>
    </template>
      <section v-for="s in sections" :key="s.title" class="mt-6 rounded-xl border bg-card">
        <h3 v-if="sections.length > 1" class="border-b px-4 py-2.5 text-sm font-semibold">{{ s.title }}</h3>
        <p v-if="!s.entries.length" class="px-4 py-4 text-[0.8125rem] text-muted-foreground">{{ t("auditView.empty") }}</p>
        <ol v-else class="divide-y divide-border/80">
          <li v-for="e in s.entries" :key="e.seq" class="flex gap-2 px-4 py-2 text-[0.8125rem]">
            <span :class="cn('mt-1.5 size-1.5 shrink-0 rounded-full', DOT[e.category])" />
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline gap-2"><span>{{ auditSentence(e) }}</span><time class="ml-auto shrink-0 text-[0.6875rem] text-muted-foreground">{{ when(e.ts) }}</time></div>
              <p v-if="e.detail" class="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">{{ e.detail }}</p>
            </div>
          </li>
        </ol>
      </section>
  </PageShell>
</template>
