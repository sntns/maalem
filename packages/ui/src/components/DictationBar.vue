<script setup lang="ts">
import { Check, RotateCcw, X } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { TONE_CLASS } from "@/lib/attention";
import { dictationKey } from "@/lib/dictation";
import { covered } from "@/lib/lightbox";
import { cn } from "@/lib/utils";
import { dictation } from "@/lib/voice";
import { useMaalem } from "@/stores/maalem";

/** Under the text of the composer while one dictates, or while the speech model is not there yet (`offer`). */
defineProps<{ offer: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const store = useMaalem();
const { phase, level, seconds, mute, error } = dictation;
const time = computed(() => `${Math.floor(seconds.value / 60)}:${String(seconds.value % 60).padStart(2, "0")}`);
const size = (bytes: number) => t("dictation.size", { n: Math.round(bytes / 1e6) });
const got = computed(() => (store.speech?.is === "downloading" ? Math.floor((store.speech.got / store.speech.bytes) * 100) : 0));
const bar = ref<HTMLElement>();

// before the composer and the page, which have uses of their own for these keys
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return;
  const at = e.target instanceof Element ? e.target : document.body;
  const here = at === document.body || !!at.closest("textarea[data-composer], [data-mic]") || (e.key === "Escape" && !!bar.value?.contains(at)); // a button of this bar keeps its own Enter
  const act = dictationKey(e.key, phase.value, { here, covered: covered() });
  if (!act) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  dictation[act]();
}
onMounted(() => window.addEventListener("keydown", onKey, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
const BUTTON = "inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 hover:bg-accent hover:text-foreground max-md:h-8";
</script>

<template>
  <div ref="bar" class="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-1 py-0.5 text-[0.75rem] text-muted-foreground" data-dictation>
    <template v-if="phase === 'listening' || phase === 'asking'">
      <span class="grid size-4 shrink-0 place-items-center" aria-hidden="true"><span class="size-2.5 rounded-full bg-red-400 transition-transform duration-100 motion-reduce:transition-none" :style="{ transform: `scale(${phase === 'asking' ? 0.6 : 0.6 + level})` }" /></span>
      <span role="status" :class="cn(mute && TONE_CLASS.error.text)">{{ t(phase === "asking" ? "dictation.asking" : mute ? "dictation.mute" : "dictation.listening") }}</span>
      <span v-if="phase === 'listening'" class="tabular-nums" aria-hidden="true">{{ time }}</span>
      <span class="ml-auto flex gap-1.5">
        <button type="button" :class="BUTTON" :title="t('dictation.cancelKey')" @click="dictation.cancel()"><X class="size-3" />{{ t("dictation.cancel") }}</button>
        <button type="button" :class="cn(BUTTON, 'border-transparent bg-foreground text-background hover:bg-foreground hover:text-background hover:opacity-90')" :title="t('dictation.finishKey')" @click="dictation.finish()"><Check class="size-3" />{{ t("dictation.finish") }}</button>
      </span>
    </template>
    <template v-else-if="phase === 'writing'">
      <span role="status">{{ t("dictation.writing") }}</span>
      <button type="button" :class="cn(BUTTON, 'ml-auto')" :title="t('dictation.cancelKey')" @click="dictation.cancel()"><X class="size-3" />{{ t("dictation.cancel") }}</button>
    </template>
    <template v-else-if="phase === 'failed'">
      <span role="alert" :class="cn('min-w-0 break-words', TONE_CLASS.error.text)">{{ t("dictation.failed", { reason: error }) }}</span>
      <span class="ml-auto flex gap-1.5">
        <button type="button" :class="BUTTON" @click="dictation.cancel()">{{ t("dictation.drop") }}</button>
        <button type="button" :class="BUTTON" @click="dictation.retry()"><RotateCcw class="size-3" />{{ t("dictation.retry") }}</button>
      </span>
    </template>
    <template v-else-if="offer">
      <span v-if="store.speech?.is === 'downloading'" class="flex min-w-0 flex-1 items-center gap-2" role="status">
        <span class="shrink-0">{{ t("dictation.downloading") }}</span>
        <span class="h-1 min-w-10 max-w-48 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span class="block h-full bg-foreground/60" :style="{ width: `${got}%` }" /></span>
        <span class="shrink-0 tabular-nums">{{ got }} %</span>
      </span>
      <span v-else-if="store.speech?.is === 'ready'" class="min-w-0" role="status">{{ t("dictation.ready") }}</span>
      <span v-else-if="store.speech?.is === 'missing'" class="min-w-0 flex-1 basis-64">
        <span v-if="store.speech.error" :class="cn('block', TONE_CLASS.error.text)">{{ t("dictation.installFailed", { reason: store.speech.error }) }}</span>
        {{ store.isAdmin ? t("dictation.install", { size: size(store.speech.bytes) }) : t("dictation.askAdmin") }}
      </span>
      <span class="ml-auto flex gap-1.5">
        <button v-if="store.speech?.is === 'missing' && store.isAdmin" type="button" :class="BUTTON" @click="store.installSpeech()">{{ t(store.speech.error ? "dictation.retry" : "dictation.download") }}</button>
        <button type="button" :class="BUTTON" :aria-label="t('dictation.close')" :title="t('dictation.close')" @click="emit('close')"><X class="size-3" /></button>
      </span>
    </template>
  </div>
</template>
