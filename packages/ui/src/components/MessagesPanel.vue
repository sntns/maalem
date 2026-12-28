<script setup lang="ts">
import { ArrowRight } from "@lucide/vue";
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Textarea } from "@/components/ui/textarea";
import { formatTag } from "@/i18n";
import { threadFocus } from "@/lib/thread";
import { threadPeople, threadView, type ThreadEntry } from "@/lib/threadview";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** The shared thread of messages between sessions (side panel "Messages"): who wrote to whom, and what waits for the person. */
const { t } = useI18n();
const store = useMaalem();
const filter = ref("");
const people = computed(() => threadPeople(store.thread));
const entries = computed(() => threadView(store.thread, store.handoffs, filter.value));
const mode = computed(() => {
  const v = store.setting<string>("coordination.delivery");
  return v === "auto" || v === "linked" ? v : "approve";
});

const editing = ref("");
const edited = ref("");
function edit(m: ThreadEntry) {
  editing.value = m.id;
  edited.value = m.text;
}
function approve(m: ThreadEntry) {
  store.decideHandoff(m.id, "approve", editing.value === m.id && edited.value.trim() && edited.value !== m.text ? { text: edited.value } : {});
  editing.value = "";
}
function refuse(m: ThreadEntry) {
  store.decideHandoff(m.id, "reject");
  editing.value = "";
}

const STATUS_CLASS: Record<string, string> = {
  held: "bg-amber-500/15 text-amber-300",
  approved: "bg-sky-500/15 text-sky-300",
  rejected: "bg-red-500/15 text-red-300",
  delivered: "bg-emerald-500/15 text-emerald-300",
  read: "bg-emerald-500/15 text-emerald-300",
};
const status = (m: ThreadEntry) => (m.status === "held" && m.held && m.held !== "mode" ? t(`messagesPanel.held.${m.held}`) : t(`messagesPanel.status.${m.status}`));
const inWorkspace = (id: string) => store.wsSessions.some((s) => s.id === id);
const time = (ts: number) => new Date(ts).toLocaleTimeString(formatTag.value, { hour: "2-digit", minute: "2-digit" });

// a link of the transcript (or a notification) asked for one message: bring it into view
const list = ref<HTMLElement>();
watch(
  [threadFocus, () => entries.value.length],
  async ([id]) => {
    if (!id) return;
    if (!entries.value.some((m) => m.id === id)) filter.value = "";
    await nextTick();
    list.value?.querySelector(`[data-message="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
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
      <button v-for="p in people" :key="p.id" type="button" :class="cn('max-w-40 truncate rounded-full border px-2 py-0.5 text-[0.6875rem]', filter === p.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50')" :aria-pressed="filter === p.id" @click="filter = filter === p.id ? '' : p.id">{{ p.title }}</button>
    </div>
    <div ref="list" class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
      <p v-if="!entries.length" class="px-1 py-2 text-xs text-muted-foreground">{{ t("messagesPanel.empty") }}</p>
      <article
        v-for="m in entries"
        :key="m.id"
        :data-message="m.id"
        :class="cn('mb-2 rounded-lg border bg-card px-2.5 py-2', m.pending && 'border-amber-500/40', threadFocus === m.id && 'ring-2 ring-sky-500/70')"
      >
        <header class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
          <button type="button" class="max-w-36 truncate font-medium hover:underline disabled:no-underline" :disabled="!inWorkspace(m.from)" @click="store.select(m.from)">{{ m.fromTitle || store.sessionLabel(m.from) }}</button>
          <span v-if="m.fromWorkspace" class="text-muted-foreground">· {{ m.fromWorkspace }}</span>
          <ArrowRight class="size-3 shrink-0 text-muted-foreground" />
          <button type="button" class="max-w-36 truncate font-medium hover:underline disabled:no-underline" :disabled="!inWorkspace(m.to)" @click="store.select(m.to)">{{ m.toTitle || store.sessionLabel(m.to) }}</button>
          <span v-if="m.toWorkspace" class="text-muted-foreground">· {{ m.toWorkspace }}</span>
          <span :class="cn('whitespace-nowrap rounded-full px-1.5 text-[0.625rem]', STATUS_CLASS[m.status])">{{ status(m) }}</span>
          <time class="ml-auto text-[0.625rem] text-muted-foreground" :datetime="new Date(m.ts).toISOString()">{{ time(m.ts) }}</time>
        </header>
        <Textarea v-if="editing === m.id" v-model="edited" class="mt-1.5 min-h-20 text-xs" :aria-label="t('messagesPanel.editLabel')" />
        <p v-else class="mt-1 whitespace-pre-wrap break-words text-[0.8125rem] leading-relaxed">{{ m.text }}</p>
        <div v-if="m.pending" class="mt-2 flex flex-wrap gap-1.5">
          <button type="button" class="rounded bg-foreground px-2 py-0.5 text-xs text-background hover:opacity-90" @click="approve(m)">{{ m.held === "loop" ? t("messagesPanel.approveLoop") : t("messagesPanel.approve") }}</button>
          <button v-if="editing !== m.id" type="button" class="rounded border px-2 py-0.5 text-xs hover:bg-accent" @click="edit(m)">{{ t("messagesPanel.edit") }}</button>
          <button type="button" class="rounded border px-2 py-0.5 text-xs hover:bg-accent" @click="refuse(m)">{{ t("messagesPanel.refuse") }}</button>
        </div>
      </article>
    </div>
  </section>
</template>
