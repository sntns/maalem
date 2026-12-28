<script setup lang="ts">
import { ArrowUp, Check, RotateCcw, X } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { TONE_CLASS } from "@/lib/attention";
import { dictationKey } from "@/lib/dictation";
import { covered } from "@/lib/lightbox";
import { isMobile } from "@/lib/mobile";
import { cn } from "@/lib/utils";
import { dictation } from "@/lib/voice";
import { useMaalem } from "@/stores/maalem";

/**
 * `active`: one dictates here, and this line stands in place of the composer's own (same height, its last button still sends). Otherwise a
 * line above it: a recording that could not be written down, or the speech model that is not there yet (`offer`).
 */
defineProps<{ offer: boolean; active: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const store = useMaalem();
const { phase, level, seconds, mute, error } = dictation;
const time = computed(() => `${Math.floor(seconds.value / 60)}:${String(seconds.value % 60).padStart(2, "0")}`);
const size = (bytes: number) => t("dictation.size", { n: Math.round(bytes / 1e6) });
const got = computed(() => (store.speech?.is === "downloading" ? Math.floor((store.speech.got / store.speech.bytes) * 100) : 0));
const bar = ref<HTMLElement>();
const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

// before the composer and the page, which have uses of their own for these keys
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return;
  const at = e.target instanceof Element ? e.target : document.body;
  const here = at === document.body || !!at.closest("textarea[data-composer], [data-mic]") || (e.key === "Escape" && !!bar.value?.contains(at)); // a button of this bar keeps its own Enter
  const act = dictationKey(e, phase.value, { here, covered: covered(), newLine: isMobile.value || touch });
  if (!act) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (act === "cancel") dictation.cancel();
  else dictation.finish(act === "send");
}
onMounted(() => window.addEventListener("keydown", onKey, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
/** The voice, as bars that all follow its level: the middle ones more. */
const BARS = [0.45, 0.8, 1, 0.7, 0.4];
const ICON = "grid size-6 shrink-0 place-items-center rounded-md disabled:pointer-events-none disabled:opacity-40 max-md:size-8";
const BUTTON = "inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 hover:bg-accent hover:text-foreground max-md:h-8";
</script>

<template>
  <div v-if="active" ref="bar" class="flex min-w-0 items-center gap-2 text-[0.75rem] text-muted-foreground" data-dictation>
    <button type="button" :class="cn(ICON, 'hover:bg-accent hover:text-foreground')" :title="t('dictation.cancelKey')" :aria-label="t('dictation.cancel')" data-cancel @click="dictation.cancel()"><X class="size-3.5" /></button>
    <span v-if="phase === 'listening' && !mute" class="flex h-4 shrink-0 items-center gap-0.5" aria-hidden="true">
      <span v-for="(b, i) in BARS" :key="i" class="h-full w-0.5 rounded-full bg-red-400 transition-transform duration-100 motion-reduce:transition-none" :style="{ transform: `scaleY(${0.2 + 0.8 * Math.min(1, level * b * 1.4)})` }" />
    </span>
    <span v-if="phase === 'listening' && !mute" class="tabular-nums" aria-hidden="true">{{ time }}</span>
    <span role="status" :class="cn('min-w-0 truncate', phase === 'listening' && (mute ? TONE_CLASS.error.text : 'sr-only'))">{{ t(phase === "asking" ? "dictation.asking" : phase === "writing" ? "dictation.writing" : mute ? "dictation.mute" : "dictation.listening") }}</span>
    <div class="ml-auto flex shrink-0 items-center gap-1">
      <button type="button" :class="cn(ICON, 'hover:bg-accent hover:text-foreground')" :disabled="phase !== 'listening'" :title="t('dictation.keep')" :aria-label="t('dictation.keep')" data-keep @click="dictation.finish()"><Check class="size-3.5" /></button>
      <button type="button" :class="cn(ICON, 'bg-primary text-primary-foreground')" :disabled="phase !== 'listening'" :title="t('dictation.sendKey')" :aria-label="t('dictation.sendKey')" data-send @click="dictation.finish(true)"><ArrowUp class="size-3.5" /></button>
    </div>
  </div>
  <div v-else ref="bar" class="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-1 py-0.5 text-[0.75rem] text-muted-foreground" data-dictation>
    <template v-if="phase === 'failed'">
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
