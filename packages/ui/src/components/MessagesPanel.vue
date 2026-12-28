<script setup lang="ts">
import { ArrowRight } from "@lucide/vue";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Textarea } from "@/components/ui/textarea";
import { formatTag } from "@/i18n";
import { threadAsk, threadFocus } from "@/lib/thread";
import { threadPeople, threadView, type ThreadEntry } from "@/lib/threadview";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** The shared thread of messages between sessions (the Messages page; a list page on a phone): who wrote to whom, and what waits for the person. */
const { t } = useI18n();
const store = useMaalem();
const filter = ref("");
const people = computed(() => threadPeople(threadView(store.thread, store.handoffs, "")));
const entries = computed(() => threadView(store.thread, store.handoffs, filter.value));
const mode = computed(() => {
  const v = store.setting<string>("coordination.delivery");
  return v === "auto" || v === "linked" ? v : "approve";
});

const editing = ref("");
const edited = ref("");
/** Decisions sent and not answered yet: a second click must not send another. */
const deciding = ref(new Set<string>());
function edit(m: ThreadEntry) {
  editing.value = m.id;
  edited.value = m.text;
}
function decide(m: ThreadEntry, decision: "approve" | "reject") {
  if (deciding.value.has(m.id)) return;
  deciding.value.add(m.id);
  const text = decision === "approve" && editing.value === m.id && edited.value.trim() && edited.value !== m.text ? { text: edited.value } : {};
  store.decideHandoff(m.id, decision, text);
  if (editing.value === m.id) editing.value = "";
}
// a decision that did not take (refused by the daemon) can be made again once the list says it still waits
watch(() => store.handoffs, () => (deciding.value = new Set([...deciding.value].filter((id) => store.handoffs.some((h) => h.id === id && h.status === "pending")))));
/** A session of the page by its title now, else the one the message kept. */
const shortName = (id: string, title?: string) => store.sessions.find((s) => s.id === id)?.title || title || id;

const STATUS_CLASS: Record<string, string> = {
  held: "bg-amber-500/15 text-amber-300",
  approved: "bg-sky-500/15 text-sky-300",
  rejected: "bg-red-500/15 text-red-300",
  delivered: "bg-emerald-500/15 text-emerald-300",
  read: "bg-emerald-500/15 text-emerald-300",
};
const status = (m: ThreadEntry) => (m.status === "held" && m.held && m.held !== "mode" ? t(`messagesPanel.held.${m.held}`) : t(`messagesPanel.status.${m.status}`));
const inWorkspace = (id: string) => store.wsSessions.some((s) => s.id === id);
// the date too when it was not today
const time = (ts: number) => {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(formatTag.value, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString(formatTag.value, { dateStyle: "short", timeStyle: "short" });
};

// a link of the transcript (or a notification) asked for one message: bring it into view once (it may arrive a moment later)
const list = ref<HTMLElement>();
let shown = -1;
// else it opens on the latest, where what waits is
onMounted(() => { if (!threadFocus.value) list.value?.lastElementChild?.scrollIntoView({ block: "end" }); });
watch(
  [threadAsk, () => entries.value.length],
  async () => {
    const id = threadFocus.value;
    if (!id || shown === threadAsk.value) return;
    if (!entries.value.some((m) => m.id === id)) {
      if (filter.value) filter.value = "";
      return;
    }
    await nextTick();
    const el = list.value?.querySelector(`[data-message="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    shown = threadAsk.value;
  },
  { immediate: true },
);
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" :aria-label="t('activity.messages')">
    <p class="px-3 pt-2 text-xs text-muted-foreground">
      {{ t("messagesPanel.mode") }} <span :class="cn('font-medium', mode === 'auto' ? 'text-emerald-400' : 'text-foreground')">{{ t(`messagesPanel.modes.${mode}`) }}</span>
    </p>
    <div v-if="people.length > 1" class="flex flex-wrap gap-1 px-3 pt-2" role="group" :aria-label="t('messagesPanel.filter')">
      <button type="button" :class="cn('rounded-full border px-2 py-0.5 text-[0.6875rem]', !filter ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50')" :aria-pressed="!filter" @click="filter = ''">{{ t("messagesPanel.all") }}</button>
      <button v-for="p in people" :key="p.id" type="button" :class="cn('max-w-40 truncate rounded-full border px-2 py-0.5 text-[0.6875rem]', filter === p.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50')" :aria-pressed="filter === p.id" @click="filter = filter === p.id ? '' : p.id">{{ shortName(p.id, p.title === p.id ? "" : p.title) }}</button>
    </div>
    <div ref="list" class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
      <p v-if="!entries.length" class="px-1 py-2 text-xs text-muted-foreground">{{ t("messagesPanel.empty") }}</p>
      <article
        v-for="m in entries"
        :key="m.id"
        :data-message="m.id"
        :class="cn('mb-2 rounded-lg border bg-card px-2.5 py-2', m.pending && 'border-amber-500/40', threadFocus === m.id && 'ring-2 ring-sky-500/70')"
        :aria-current="threadFocus === m.id ? 'true' : undefined"
      >
        <header class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
          <button type="button" class="max-w-60 truncate font-medium hover:underline disabled:no-underline" :disabled="!inWorkspace(m.from)" @click="store.select(m.from)">{{ shortName(m.from, m.fromTitle) }}</button>
          <span v-if="m.fromWorkspace" class="text-muted-foreground">· {{ m.fromWorkspace }}</span>
          <ArrowRight class="size-3 shrink-0 text-muted-foreground" />
          <button type="button" class="max-w-60 truncate font-medium hover:underline disabled:no-underline" :disabled="!inWorkspace(m.to)" @click="store.select(m.to)">{{ shortName(m.to, m.toTitle) }}</button>
          <span v-if="m.toWorkspace" class="text-muted-foreground">· {{ m.toWorkspace }}</span>
          <span :class="cn('whitespace-nowrap rounded-full px-1.5 text-[0.625rem]', STATUS_CLASS[m.status])" :title="m.older ? t('messagesPanel.older') : undefined">{{ status(m) }}</span>
          <time class="ml-auto text-[0.625rem] text-muted-foreground" :datetime="new Date(m.ts).toISOString()">{{ time(m.ts) }}</time>
        </header>
        <Textarea v-if="editing === m.id" v-model="edited" class="mt-1.5 min-h-20 text-xs" :aria-label="t('messagesPanel.editLabel')" />
        <p v-else class="mt-1 whitespace-pre-wrap break-words text-[0.8125rem] leading-relaxed">{{ m.text }}</p>
        <div v-if="m.pending" class="mt-2 flex flex-wrap gap-1.5">
          <button type="button" class="rounded bg-foreground px-2 py-0.5 text-xs text-background hover:opacity-90" @click="decide(m, 'approve')">{{ m.held === "loop" ? t("messagesPanel.approveLoop") : t("messagesPanel.approve") }}</button>
          <button v-if="editing !== m.id" type="button" class="rounded border px-2 py-0.5 text-xs hover:bg-accent" @click="edit(m)">{{ t("messagesPanel.edit") }}</button>
          <button type="button" class="rounded border px-2 py-0.5 text-xs hover:bg-accent" @click="decide(m, 'reject')">{{ t("messagesPanel.refuse") }}</button>
        </div>
      </article>
    </div>
  </section>
</template>
