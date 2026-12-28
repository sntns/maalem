<script setup lang="ts">
import type { CiJob } from "@maalem/protocol";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { noteWhere } from "@/lib/ci";

/** Why a job failed: what it says, on its lines of code, then the end of what the failed step wrote. All of it is text somebody pushed. */
const props = defineProps<{ job: CiJob; log?: { text?: string; error?: string }; /** Its files can be opened. */ files?: boolean }>();
const emit = defineEmits<{ file: [path: string, line?: number] }>();
const { t } = useI18n();
const END = 12;
const all = ref(false);
const lines = computed(() => (props.log?.text ?? "").split("\n"));
const cut = computed(() => !all.value && lines.value.length > END);
</script>

<template>
  <div v-if="job.notes?.length || job.log" class="my-1.5 divide-y divide-border/80 overflow-hidden rounded-lg border text-xs">
    <div v-for="(n, i) in job.notes" :key="i" class="px-3 py-2">
      <component :is="files ? 'button' : 'span'" v-if="n.path" v-bind="files ? { type: 'button' } : {}" :class="['block max-w-full truncate text-left font-mono text-sky-400', files && 'hover:underline']" :title="noteWhere(n)" @click="files && emit('file', n.path, n.line)">{{ noteWhere(n) }}</component>
      <p class="whitespace-pre-wrap break-words leading-normal">{{ n.message }}</p>
    </div>
    <div v-if="job.log" class="bg-muted/40 px-3 py-2">
      <p v-if="!log?.text" class="text-muted-foreground">{{ log?.error ?? (log?.text === "" ? t("ci.emptyLog") : t("ci.readingLog")) }}</p>
      <template v-else>
        <button v-if="cut" type="button" class="mb-1 text-sky-400 hover:underline" @click="all = true">{{ t("ci.wholeLog") }}</button>
        <pre class="max-h-96 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[0.6875rem] leading-4">{{ (cut ? lines.slice(-END) : lines).join("\n") }}</pre>
      </template>
    </div>
  </div>
</template>
