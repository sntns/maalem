<script setup lang="ts">
import { ArrowRight } from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import FoldedText from "./FoldedText.vue";
import SelectMenu from "./SelectMenu.vue";
import { Button } from "@/components/ui/button";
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
const sessionChoices = computed(() => [{ value: "", label: t("messagesPanel.all") }, ...people.value.map((p) => ({ value: p.id, label: shortName(p.id, p.title === p.id ? "" : p.title) }))]);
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

/** Only what asks something of the person, or was refused, has a colour. */
const STATUS_CLASS: Partial<Record<string, string>> = { held: "font-medium text-amber-300", rejected: "text-red-300" };
const status = (m: ThreadEntry) => (m.status === "held" && m.held && m.held !== "mode" ? t(`messagesPanel.held.${m.held}`) : t(`messagesPanel.status.${m.status}`));
const inWorkspace = (id: string) => store.wsSessions.some((s) => s.id === id);
// the date too when it was not today
const time = (ts: number) => {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(formatTag.value, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString(formatTag.value, { dateStyle: "short", timeStyle: "short" });
};

// It opens on the latest, where what waits is, and stays there while messages arrive and unfold, until the person scrolls up.
const list = ref<HTMLElement>();
const content = ref<HTMLElement>();
let atEnd = !threadFocus.value;
const scrolled = () => { if (list.value) atEnd = list.value.scrollHeight - list.value.scrollTop - list.value.clientHeight < 24; };
let grows: ResizeObserver | undefined;
onMounted(() => {
  grows = new ResizeObserver(() => { if (atEnd && list.value) list.value.scrollTop = list.value.scrollHeight; });
  grows.observe(content.value!);
});
onBeforeUnmount(() => grows?.disconnect());

// a link of the transcript (or a notification) asked for one message: bring it into view once (it may arrive a moment later)
let shown = -1;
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
    atEnd = false;
    el.scrollIntoView({ block: "nearest" });
    shown = threadAsk.value;
  },
  { immediate: true },
);
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" :aria-label="t('activity.messages')">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2 pb-3 pt-1">
      <p class="min-w-0 flex-1 basis-56 text-[0.84375rem] text-muted-foreground">
        {{ t(`messagesPanel.modes.${mode}`) }} <button v-if="store.isAdmin" type="button" class="underline decoration-dotted underline-offset-2 hover:text-foreground" @click="store.showWorkspace('coordination.delivery')">{{ t("messagesPanel.change") }}</button>
      </p>
      <SelectMenu v-if="people.length > 1" v-model="filter" class="w-48 rounded-lg text-[0.8125rem] max-md:w-full" :label="t('messagesPanel.filter')" :options="sessionChoices" />
    </div>
    <div ref="list" class="relative min-h-0 flex-1 overflow-y-auto pb-6 [scrollbar-gutter:stable] md:-mx-3 md:px-3" @scroll.passive="scrolled">
      <div ref="content" class="divide-y divide-border/80 rounded-xl border bg-card">
        <p v-if="!entries.length" class="px-4 py-5 text-[0.8125rem] text-muted-foreground">{{ t("messagesPanel.empty") }}</p>
        <article
          v-for="m in entries"
          :key="m.id"
          :data-message="m.id"
          :class="cn('px-4 py-3 first:rounded-t-xl last:rounded-b-xl', m.pending && 'bg-amber-500/5', threadFocus === m.id && 'ring-2 ring-inset ring-sky-500/60')"
          :aria-current="threadFocus === m.id ? 'true' : undefined"
        >
          <header class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.8125rem]">
            <button type="button" class="max-w-60 truncate font-medium enabled:hover:underline" :disabled="!inWorkspace(m.from)" @click="store.select(m.from)">{{ shortName(m.from, m.fromTitle) }}</button>
            <span v-if="m.fromWorkspace" class="text-muted-foreground">· {{ m.fromWorkspace }}</span>
            <ArrowRight class="size-3 shrink-0 text-muted-foreground" />
            <button type="button" class="max-w-60 truncate font-medium enabled:hover:underline" :disabled="!inWorkspace(m.to)" @click="store.select(m.to)">{{ shortName(m.to, m.toTitle) }}</button>
            <span v-if="m.toWorkspace" class="text-muted-foreground">· {{ m.toWorkspace }}</span>
            <span class="ml-auto whitespace-nowrap text-xs text-muted-foreground"><span :class="STATUS_CLASS[m.status]" :title="m.older ? t('messagesPanel.older') : undefined">{{ status(m) }}</span> · <time class="tabular-nums" :datetime="new Date(m.ts).toISOString()">{{ time(m.ts) }}</time></span>
          </header>
          <Textarea v-if="editing === m.id" v-model="edited" class="mt-1.5 min-h-20 text-[0.8125rem]" :aria-label="t('messagesPanel.editLabel')" />
          <!-- what waits for an answer is read whole before it is given; so is the message a link led to -->
          <FoldedText v-else class="mt-1 text-[0.8125rem] leading-relaxed" :text="m.text" :open="m.pending || threadFocus === m.id" />
          <div v-if="m.pending" class="mt-2.5 flex flex-wrap gap-2">
            <Button size="sm" @click="decide(m, 'approve')">{{ m.held === "loop" ? t("messagesPanel.approveLoop") : t("messagesPanel.approve") }}</Button>
            <Button v-if="editing !== m.id" size="sm" variant="outline" @click="edit(m)">{{ t("messagesPanel.edit") }}</Button>
            <Button size="sm" variant="outline" @click="decide(m, 'reject')">{{ t("messagesPanel.refuse") }}</Button>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>
