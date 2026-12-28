<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import Markdown from "./Markdown.vue";
import { firstLine, type Carried } from "@/lib/carried";
import type { FileLink } from "@/lib/filelink";
import { openThread } from "@/lib/thread";
import { useMaalem } from "@/stores/maalem";

/** A message another session wrote, quoted in the transcript: who wrote it and its first line, the rest on "Read". */
const props = defineProps<{ message: Extract<Carried, { kind: "message" }> }>();
defineEmits<{ file: [link: FileLink] }>();
const { t } = useI18n();
const store = useMaalem();
const open = ref(false);
const title = computed(() => {
  const m = props.message;
  return store.sessions.find((s) => s.id === m.session)?.title || m.title || m.session || "?";
});
const line = computed(() => firstLine(props.message.text));
// nothing to unfold when the line is the message
const more = computed(() => line.value.length > 90 || props.message.text.trim().includes("\n"));
</script>

<template>
  <!-- not a <blockquote>: Markdown styles would put quotation marks around its text -->
  <section class="min-w-0 border-l-2 border-foreground/15 pl-3 text-[0.8125rem] leading-relaxed">
    <p class="truncate font-semibold">{{ t("transcriptView.messageFrom", { title }) }}</p>
    <div v-if="open" class="text-muted-foreground"><Markdown :text="message.text" @file="$emit('file', $event)" /></div>
    <p v-else class="flex min-w-0 items-baseline gap-1.5 text-muted-foreground"><span :class="more ? 'truncate' : 'break-words'">{{ line }}</span><button v-if="more" type="button" class="shrink-0 text-sky-400 hover:underline" aria-expanded="false" :aria-label="t('transcriptView.readMessageOf', { title })" @click="open = true">{{ t("transcriptView.readMessage") }}</button></p>
    <p v-if="open" class="mt-1 flex gap-3">
      <button type="button" class="text-sky-400 hover:underline" aria-expanded="true" @click="open = false">{{ t("transcriptView.foldMessage") }}</button>
      <button v-if="message.id" type="button" class="text-sky-400 hover:underline" :aria-label="t('transcriptView.seeThreadOf', { title })" @click="openThread(message.id)">{{ t("transcriptView.seeThread") }}</button>
    </p>
  </section>
</template>
