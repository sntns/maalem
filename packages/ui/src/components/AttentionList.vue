<script setup lang="ts">
import { BellRing, Check, X } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { ATTENTION_LABEL, attentionCounts, quickAnswers, type AttentionItem, type ElsewhereItem } from "@/lib/attention";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * What waits on the person: the sessions of this workspace, then those of the other workspaces and machines, with what happened
 * since they left and the approvals answerable in place. On a desktop it stays at
 * the foot of the left column (`column`), where the dots of the sessions already tell the turns that ended here.
 */
const props = defineProps<{ column?: boolean }>();
const store = useMaalem();
const { t } = useI18n();
const emit = defineEmits<{ picked: [id: string] }>();

type Row = AttentionItem & Partial<Pick<ElsewhereItem, "daemon" | "place" | "workspaceId">>;
const rows = computed<Row[]>(() => [...(props.column ? store.attention.filter((i) => i.kind !== "done") : store.attention), ...store.elsewhere]);
const summary = computed(() => attentionCounts(rows.value).map(([kind, n]) => `${n} ${ATTENTION_LABEL[kind]}`).join(" · "));
const open = (i: Row) => (i.daemon === undefined ? emit("picked", i.sessionId) : store.openElsewhere(i as ElsewhereItem));
const answers = (i: Row) => (i.kind === "approval" ? quickAnswers(i.ask) : {});
</script>

<template>
  <section v-if="column && rows.length" class="overflow-y-auto" :aria-label="t('sessionPicker.attention')">
    <h2 class="px-2.5 pb-1 pt-3 text-[0.72rem] font-medium text-amber-300">{{ t("sessionPicker.attention") }} · {{ rows.length }}</h2>
    <div v-for="i in rows" :key="`${i.daemon ?? ''}/${i.sessionId}`" class="rounded-[7px] hover:bg-sidebar-accent/60">
      <button type="button" class="block w-full px-2.5 py-1.5 text-left text-[0.8125rem]" @click="open(i)">
        <span class="block truncate">{{ i.title }}</span>
        <span class="block truncate text-xs text-muted-foreground">{{ i.count > 1 ? `${i.count} · ` : "" }}{{ ATTENTION_LABEL[i.kind] }}<template v-if="i.place"> · {{ i.place }}</template></span>
        <span v-if="i.ask?.title" class="block truncate font-mono text-[0.6875rem] text-muted-foreground" :title="i.ask.title">{{ i.ask.title }}</span>
      </button>
      <div v-if="answers(i).allow || answers(i).reject" class="flex gap-1.5 px-2.5 pb-2">
        <button v-if="answers(i).allow" type="button" class="h-6 rounded-md bg-foreground px-2 text-xs text-background hover:opacity-90" @click="store.answer(i, answers(i).allow!)">{{ t("attention.allow") }}</button>
        <button v-if="answers(i).reject" type="button" class="h-6 rounded-md border bg-background px-2 text-xs hover:bg-accent" @click="store.answer(i, answers(i).reject!)">{{ t("attention.reject") }}</button>
      </div>
    </div>
  </section>
  <section v-else-if="rows.length" class="overflow-y-auto bg-amber-500/5" :aria-label="t('sessionPicker.attention')">
    <div class="flex items-center gap-1.5 px-3 pb-0.5 pt-1.5 text-[0.6875rem] uppercase tracking-wide text-amber-300">
      <BellRing class="size-3.5" /> {{ t("sessionPicker.attention") }} <span class="tabular-nums">{{ rows.length }}</span>
    </div>
    <p v-if="rows.length > 1" class="px-3 pb-1 text-[0.6875rem] text-muted-foreground">{{ summary }}</p>
    <div v-for="i in rows" :key="`${i.daemon ?? ''}/${i.sessionId}`" class="flex items-center hover:bg-accent/50">
      <button type="button" class="flex min-h-8 min-w-0 flex-1 items-center gap-2 px-3 py-1 text-left text-[0.75rem]" @click="open(i)">
        <span :class="cn('size-1.5 shrink-0 rounded-full', i.kind === 'approval' && 'bg-amber-400', i.kind === 'error' && 'bg-red-400', i.kind === 'handoff' && 'bg-sky-400', i.kind === 'done' && 'bg-emerald-400')" />
        <span class="min-w-0 flex-1">
          <span class="block truncate">{{ i.title }}</span>
          <span v-if="i.ask?.title" class="block truncate font-mono text-[0.6875rem] text-muted-foreground" :title="i.ask.title">{{ i.ask.title }}</span>
          <span v-if="i.place" class="block truncate text-[0.6875rem] text-muted-foreground">{{ i.place }}</span>
        </span>
        <span v-if="!answers(i).allow" class="shrink-0 text-[0.6875rem] text-muted-foreground">{{ i.count > 1 ? `${i.count} · ` : "" }}{{ ATTENTION_LABEL[i.kind] }}</span>
      </button>
      <button v-if="answers(i).allow" type="button" class="grid size-8 shrink-0 place-items-center text-emerald-400 hover:bg-accent max-md:size-11" :title="t('attention.allow')" :aria-label="t('attention.allow')" @click="store.answer(i, answers(i).allow!)">
        <Check class="size-4" />
      </button>
      <button v-if="answers(i).reject" type="button" class="mr-1 grid size-8 shrink-0 place-items-center text-red-400 hover:bg-accent max-md:size-11" :title="t('attention.reject')" :aria-label="t('attention.reject')" @click="store.answer(i, answers(i).reject!)">
        <X class="size-4" />
      </button>
    </div>
  </section>
</template>
