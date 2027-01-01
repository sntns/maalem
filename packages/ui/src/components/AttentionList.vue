<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { ATTENTION_LABEL, quickAnswers, type ElsewhereItem } from "@/lib/attention";
import { useMaalem } from "@/stores/maalem";

/**
 * What waits on the person in the other workspaces and machines, with the approvals answerable in place: under the sessions of this
 * workspace (a desktop's left column, a phone's list). What waits here is said by those sessions and by the Overview.
 */
const store = useMaalem();
const { t } = useI18n();
const rows = computed(() => store.elsewhere);
const answers = (i: ElsewhereItem) => (i.kind === "approval" ? quickAnswers(i.ask) : {});
</script>

<template>
  <section v-if="rows.length" class="overflow-y-auto" :aria-label="t('sessionPicker.attention')">
    <h2 class="px-2.5 pb-1 pt-3 text-[0.72rem] font-medium text-amber-300">{{ t("sessionPicker.attention") }} · {{ rows.length }}</h2>
    <div v-for="i in rows" :key="`${i.daemon}/${i.sessionId}`" class="rounded-[7px] hover:bg-sidebar-accent/60">
      <button type="button" class="block w-full px-2.5 py-1.5 text-left text-[0.8125rem]" @click="store.openElsewhere(i)">
        <span class="block truncate">{{ i.title }}</span>
        <span class="block truncate text-xs text-muted-foreground">{{ i.count > 1 ? `${i.count} · ` : "" }}{{ ATTENTION_LABEL[i.kind] }}<template v-if="i.place"> · {{ i.place }}</template></span>
        <span v-if="i.ask?.title" class="block truncate font-mono text-[0.6875rem] text-muted-foreground" :title="i.ask.title">{{ i.ask.title }}</span>
      </button>
      <div v-if="answers(i).allow || answers(i).reject" class="flex gap-1.5 px-2.5 pb-2">
        <button v-if="answers(i).allow" type="button" class="h-6 max-md:h-9 max-md:px-3 rounded-md bg-foreground px-2 text-xs text-background hover:opacity-90" @click="store.answer(i, answers(i).allow!)">{{ t("attention.allow") }}</button>
        <button v-if="answers(i).reject" type="button" class="h-6 max-md:h-9 max-md:px-3 rounded-md border bg-background px-2 text-xs hover:bg-accent" @click="store.answer(i, answers(i).reject!)">{{ t("attention.reject") }}</button>
      </div>
    </div>
  </section>
</template>
