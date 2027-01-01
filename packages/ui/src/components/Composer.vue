<script setup lang="ts">
import { ArrowUp, ChevronRight, ChevronsUp, ClipboardList, FileText, Maximize2, Mic, Paperclip, SendHorizontal, Slash, Square, Trash2, X } from "@lucide/vue";
import LinkNotice from "./LinkNotice.vue";
import { followComposer } from "@/lib/linkplace";
import { useResizeObserver } from "@vueuse/core";
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { toast } from "vue-sonner";
import { ATTACHMENT_IMAGE_TYPES, attachmentKind, type AttachmentUpload } from "@maalem/protocol";
import AgentMap from "./AgentMap.vue";
import DictationBar from "./DictationBar.vue";
import SessionOptions from "./SessionOptions.vue";
import UsageChip from "./UsageChip.vue";
import { composerDraft, newSessionDraftKey, PASTE_STORE_MAX, sessionDraftKey, storeDraft, takeDraft } from "@/lib/composerdraft";
import { continueList, enterAction, onFirstLine, onLastLine } from "@/lib/composerkeys";
import { commandText, fileText, fuzzyFilter, menuAt, moveIn, type AgentCommand } from "@/lib/composermenu";
import { isMobile } from "@/lib/mobile";
import { expandPastes, isLargePaste, lineCount, livePastes, nextPasteId, normalizePaste, PASTE_MAX_LINES, type Paste } from "@/lib/pastefold";
import { atDraft, historyStep, keptText, promptHistory } from "@/lib/prompthistory";
import { clearPending, fileMime, isText, offered, pastedName, pendingFor, promptCapsOf, refusal, sizeLabel, toBase64, toUploads, type PendingAttachment } from "@/lib/attachments";
import { spoken } from "@/lib/dictation";
import { keepSpoken } from "@/lib/newsession";
import { canRecord } from "@/lib/recorder";
import { isMac } from "@/lib/titlebar";
import { dictation } from "@/lib/voice";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * The selected session's composer, a chat field as in Claude Code: Enter sends on a desktop (a new line on a phone), lists go on by
 * themselves, Up/Down recall earlier prompts, `/` lists the agent's commands and `@` its files, a large paste stays one token, Esc
 * interrupts the agent. What is written belongs to the session and survives a reload (`lib/composerdraft.ts`).
 * `draft`: the composer of a session not started yet (`NewSessionView.vue`): the text is the `text` model, sending emits `send` (refused
 * while `canSend` is false), the pills come from the `left` / `right` slots, Maj+Tab emits `cycleMode`, `@` searches `files` (the chosen
 * repositories' checkouts, asked for with `needFiles`).
 */
const props = defineProps<{
  draft?: boolean;
  placeholder?: string;
  canSend?: boolean;
  /** The draft may go without text (a recipe brings the prompt). */
  emptyOk?: boolean;
  /** The draft's task ("" = none): its text is kept under it. */
  draftKey?: string;
  /** The draft's files for `@`; undefined while none is known. */
  files?: string[];
}>();
const emit = defineEmits<{ send: [text: string, attachments: AttachmentUpload[]]; cycleMode: []; needFiles: [] }>();
const draftText = defineModel<string>("text", { default: "" });
const store = useMaalem();
const { t } = useI18n();

/** Its folders are gone: it cannot be resumed, so nothing written here would reach the agent. */
const stranded = computed(() => !props.draft && !!store.selected?.missing && !busy.value);
/** Nothing goes into the field, and what stands just above it says why: the line of a lost connection, or the card of the missing folders. */
const cut = computed(() => store.linkHealth.state === "offline" || stranded.value);
const root = ref<HTMLElement>();
followComposer(root);

// what is written, kept per session (or per task for a new session)
const key = computed(() => (props.draft ? newSessionDraftKey(props.draftKey ?? "") : store.selectedId ? sessionDraftKey(store.selectedId) : ""));
const entry = computed(() => composerDraft(key.value));
const text = computed({
  get: () => (props.draft ? draftText.value : entry.value.text),
  set: (v: string) => {
    if (props.draft) draftText.value = v;
    else entry.value.text = v;
  },
});
// The new-session view keeps its own copy of the text (`drafts` in lib/newsession.ts): it is mirrored here, and given back after a reload.
watch(
  [key, draftText],
  ([k, v], [old]) => {
    if (!props.draft) return;
    if (k !== old && !v && entry.value.text) draftText.value = entry.value.text;
    else entry.value.text = v;
  },
  { immediate: true },
);
watch(
  () => [key.value, entry.value.text, entry.value.pastes.length] as const,
  ([k, v]) => {
    if (!v && entry.value.pastes.length) entry.value.pastes = []; // a sent or emptied draft drops its pastes
    if (!props.draft && store.selected?.workspaceId) entry.value.ws = store.selected.workspaceId; // lets the drafts of deleted sessions go
    if (k && history.index === -1) storeDraft(k); // an old prompt being looked at is not the draft: storage keeps the draft
  },
);

const area = ref<HTMLTextAreaElement>();
const modes = ref<InstanceType<typeof SessionOptions>>();
/** Something to stop: a turn, or the agent at work by itself (a message still goes straight to it then). */
const stoppable = computed(() => busy.value || !!store.selected?.ownTurn);
const busy = computed(() => store.selected?.state === "working" || store.selected?.state === "waiting-approval");

const placeholder = computed(() => {
  if (cut.value) return ""; // said just above
  if (midSpeech.value) return dictation.phase.value === "listening" ? t("dictation.listening") : "";
  if (props.draft) return props.placeholder ?? t("composer.ask");
  if (busy.value) return t(store.selected?.state === "waiting-approval" ? "composer.waits" : "composer.busy");
  if (suggestion.value) return ""; // drawn over the field instead
  if (store.selected?.resumable) return t("composer.resume");
  return t("composer.ask");
});

/**
 * Text goes in through the browser's own editing command rather than by setting the value: it lands on the field's undo stack (Ctrl/⌘ + Z
 * takes back a completed list item or an inserted path, where setting `value` would wipe the whole history), and it fires `input`, so
 * v-model and whoever listens to the field (`textarea[data-composer]`) see it. `execCommand` is deprecated but has no replacement that
 * keeps undo; where it refuses, `setRangeText` and a synthetic `input` keep the text right, without undo.
 */
function insert(s: string) {
  const el = area.value;
  if (!el || cut.value) return; // every way of putting text in by itself ends here: suggestion, menus, paste, earlier prompts
  if (document.activeElement !== el) el.focus();
  const done = s ? document.execCommand("insertText", false, s) : el.selectionStart === el.selectionEnd || document.execCommand("delete");
  if (!done) {
    el.setRangeText(s, el.selectionStart, el.selectionEnd, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  caret.value = el.selectionStart;
}
function replace(from: number, to: number, s: string) {
  const el = area.value;
  if (!el) return;
  el.focus();
  el.setSelectionRange(from, to);
  insert(s);
}

// what the agent predicts the user will say: shown as a ghost, Tab takes it
const suggestion = computed(() => (busy.value ? undefined : store.meta.suggestion));
function take() {
  if (text.value || !suggestion.value) return false;
  replace(0, 0, suggestion.value);
  return true;
}
// A touch screen has no Tab key: the grey suggestion ends with a small button that takes it. With a keyboard, "Tab to accept" is enough.
const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
function takeAndFocus() {
  if (take()) area.value?.focus();
}

// grows with its content, up to about ten lines; an empty field is one line, however narrow: its placeholder is cut, never wrapped
function fit() {
  const el = area.value;
  if (!el) return;
  el.style.height = "auto";
  if (!el.value) return;
  if (!el.scrollHeight) return; // made or changed while another tab is shown: nothing to measure, `onActivated` comes back to it
  el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
}
watch(text, () => nextTick(fit));
// the pane beside it opens, moves or closes: the lines break elsewhere (a first layout can be a few pixels wide)
let width = 0;
useResizeObserver(area, ([e]) => {
  if (!e || e.contentRect.width === width) return;
  width = e.contentRect.width;
  fit();
});
// a new session is there to be written: the field takes the keyboard at once
const focusDraft = () => props.draft && nextTick(() => area.value?.focus());
onMounted(() => (fit(), focusDraft()));
onActivated(() => (fit(), focusDraft()));

const outgoing = computed(() => expandPastes(text.value, entry.value.pastes).trim());
const attached = computed(() => pendingFor(key.value));
/** Being dictated for this very text: it is not sent without what is being said. */
const dictatedFor = ref("");
const midSpeech = computed(() => dictatedFor.value === key.value && dictation.phase.value !== "off" && dictation.phase.value !== "failed");
const sendable = computed(() => !cut.value && !midSpeech.value && (props.draft ? (!!outgoing.value || !!props.emptyOk || attached.value.length > 0) && props.canSend !== false : (!!outgoing.value || attached.value.length > 0) && !!store.selected));

/** Only spaces or empty lines: nothing one can see nor send, but the field would stay tall. */
function dropBlanks() {
  if (text.value && !text.value.trim()) text.value = "";
}
function submit() {
  if (midSpeech.value || cut.value) return; // kept in the field: sent on a lost connection, it would be gone
  if (!outgoing.value) dropBlanks();
  const out = outgoing.value;
  const files = toUploads(attached.value);
  if (props.draft) {
    if (sendable.value) emit("send", out, files); // the view clears the text and the attachments once the session exists
    return;
  }
  if ((!out && !files.length) || !store.selected) return; // while the agent works, the daemon queues it
  store.prompt(out, files);
  clearPending(key.value);
  history = atDraft();
  takeDraft(key.value);
}

// ---- the `/` and `@` menus
const caret = ref(0);
const syncCaret = () => (caret.value = area.value?.selectionStart ?? 0);
const dismissed = ref(""); // the menu closed with Esc, until what it was opened for is gone
const typed = computed(() => menuAt(text.value, caret.value));
watch(typed, (q) => { if (!q) dismissed.value = ""; });
const commands = computed<AgentCommand[]>(() => (props.draft ? [] : store.meta.commands));
const files = computed<string[] | undefined>(() => (props.draft ? props.files : store.selectedId ? store.files[store.selectedId] : undefined));
const menu = computed(() => {
  const q = typed.value;
  if (!q || `${q.kind}:${q.from}` === dismissed.value) return undefined;
  if (q.kind === "command") return commands.value.length ? q : undefined; // no command announced: a path like /tmp is just text
  return q;
});
const commandRows = computed(() => (menu.value?.kind === "command" ? fuzzyFilter(commands.value, menu.value.query, (c) => c.name) : []));
const fileRows = computed(() => (menu.value?.kind === "file" ? fuzzyFilter(files.value ?? [], menu.value.query, (f) => f) : []));
const rowCount = computed(() => (menu.value?.kind === "command" ? commandRows.value.length : fileRows.value.length));
const active = ref(0);
watch(() => [menu.value?.kind, menu.value?.query], () => (active.value = 0));
watch(() => menu.value?.kind, (k) => { if (k === "file" && props.draft) emit("needFiles"); });
const menuList = ref<HTMLElement>();
watch(active, () => nextTick(() => menuList.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })));
const menuEmpty = computed(() => {
  if (menu.value?.kind === "command") return t("composer.noCommand");
  if (!files.value?.length) return t(props.draft ? "composer.noFilesDraft" : "composer.noFiles");
  return t("composer.noFile");
});
function choose(i: number) {
  const q = menu.value;
  if (!q) return;
  const s = q.kind === "command" ? (commandRows.value[i] ? commandText(commandRows.value[i]!) : undefined) : fileRows.value[i] !== undefined ? fileText(fileRows.value[i]!) : undefined;
  if (s !== undefined) replace(q.from, q.to, s);
}
const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirName = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);
// a command that takes something shows what it expects after its name, in grey, until the person types it
const commandHint = computed(() => {
  const m = /^\/(\S+) $/.exec(text.value);
  return m ? commands.value.find((c) => c.name === m[1])?.hint : undefined;
});

// ---- Up / Down: earlier prompts of the session (from its `user_prompt` events)
let history = atDraft();
let recalling = false;
/** Leaving a session (or the page) while looking back gives it its own draft again, not the old prompt on screen. */
function leaveHistory(k: string) {
  if (!k || props.draft || history.index === -1) return;
  composerDraft(k).text = keptText(history, composerDraft(k).text);
  history = atDraft();
  storeDraft(k);
}
watch(key, (_, old) => (leaveHistory(old), (history = atDraft())));
onBeforeUnmount(() => leaveHistory(key.value));
function recall(e: KeyboardEvent, dir: "older" | "newer") {
  const el = area.value;
  if (!el || cut.value || props.draft || el.selectionStart !== el.selectionEnd) return;
  if (dir === "older" ? !onFirstLine(text.value, el.selectionStart) : !onLastLine(text.value, el.selectionStart)) return;
  const step = historyStep(history, promptHistory(store.events[store.selectedId ?? ""] ?? [], store.me?.id), dir, text.value);
  if (!step) return;
  e.preventDefault();
  history = step.pos;
  recalling = true;
  replace(0, text.value.length, step.text);
  recalling = false;
}
function onInput() {
  syncCaret();
  if (!recalling) history = atDraft(); // what the person types is their draft from now on
}

// ---- keys
function onKeydown(e: KeyboardEvent) {
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
  if (menu.value) {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && plain && !e.shiftKey) {
      e.preventDefault();
      active.value = moveIn(active.value, rowCount.value, e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (((e.key === "Enter" && !e.isComposing && e.keyCode !== 229) || e.key === "Tab") && plain && !e.shiftKey && rowCount.value) {
      e.preventDefault();
      choose(active.value);
      return;
    }
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      dismissed.value = `${menu.value.kind}:${menu.value.from}`;
      return;
    }
  }
  if (e.key === "Escape") {
    if (stoppable.value && !props.draft && !e.isComposing) {
      e.preventDefault();
      store.cancel();
    }
    return;
  }
  if (e.key === "Enter") {
    if (enterAction(e, isMobile.value || touch) === "send") {
      e.preventDefault();
      submit(); // nothing to send: nothing happens, not even a new line
    } else if (e.altKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault(); // Option + Enter does not break the line by itself in every browser
      newLine();
    }
    return;
  }
  if (e.key === "Tab") {
    if (e.shiftKey && plain) {
      e.preventDefault();
      if (props.draft) emit("cycleMode");
      else modes.value?.cycleMode();
    } else if (plain && !e.shiftKey && take()) e.preventDefault(); // otherwise Tab keeps its usual job
    return;
  }
  if ((e.key === "ArrowUp" || e.key === "ArrowDown") && plain && !e.shiftKey && !e.isComposing) recall(e, e.key === "ArrowUp" ? "older" : "newer");
}

// A new line typed at the end of a list item starts the next one (or ends the list): `beforeinput` sees it however it came (Shift +
// Enter, a phone's Enter, Alt + Enter).
function onBeforeInput(e: InputEvent) {
  if (e.isComposing || (e.inputType !== "insertLineBreak" && e.inputType !== "insertParagraph")) return;
  if (continueItem()) e.preventDefault();
}
function continueItem(): boolean {
  const el = area.value;
  const step = el && continueList(el.value, el.selectionStart, el.selectionEnd);
  if (!step) return false;
  if ("insert" in step) insert(step.insert);
  else replace(step.removeFrom, el.selectionStart, "");
  return true;
}
const newLine = () => continueItem() || insert("\n");

// ---- pictures and files: pasted, dropped or picked (lib/attachments.ts); only what the agent declared it accepts
const caps = computed(() => (props.draft ? undefined : promptCapsOf(store.events[store.selectedId ?? ""] ?? []))); // a draft's agent is not known yet: the daemon decides
const can = computed(() => offered(caps.value));
const attachTitle = computed(() => t(can.value.images && can.value.files ? "composer.attach" : can.value.images ? "composer.attachImagesOnly" : can.value.files ? "composer.attachFilesOnly" : "composer.attachNone"));
const accept = computed(() => (can.value.files ? undefined : ATTACHMENT_IMAGE_TYPES.join(",")));
const picker = ref<HTMLInputElement>();
const dragging = ref(false);
let nextKey = 1;
let pasted = 0;
async function addFiles(list: File[]) {
  if (cut.value) return;
  const target = attached.value; // the composer they were given to, even if the person switches meanwhile
  for (const f of list) {
    const mime = fileMime(f);
    const name = f.name && f.name !== "image.png" ? f.name : pastedName(mime, ++pasted); // a pasted screenshot is called image.png every time
    const no = refusal(target, { name, mime, size: f.size }, caps.value);
    if (no) {
      toast.error(t(`composer.${no.key}`, no.values));
      continue;
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await f.arrayBuffer());
    } catch {
      toast.error(t("composer.attachUnreadable", { name }));
      continue;
    }
    const kind = attachmentKind(mime);
    if (kind === "text" && !isText(bytes)) {
      toast.error(t("composer.attachBinary", { name }));
      continue;
    }
    const late = refusal(target, { name, mime, size: bytes.length }, caps.value); // others may have come in while this one was read
    if (late) {
      toast.error(t(`composer.${late.key}`, late.values));
      continue;
    }
    target.push({ key: nextKey++, name, mime, size: bytes.length, kind, data: toBase64(bytes) });
  }
}
function pick(e: Event) {
  const input = e.target as HTMLInputElement;
  void addFiles([...(input.files ?? [])]);
  input.value = ""; // the same file can be picked again
}
function removeAttachment(a: PendingAttachment) {
  const i = attached.value.indexOf(a);
  if (i !== -1) attached.value.splice(i, 1);
}
const thumb = (a: PendingAttachment) => `data:${a.mime};base64,${a.data}`;
const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
function onDrag(e: DragEvent) {
  if (!carriesFiles(e) || cut.value || (!store.selected && !props.draft)) return; // dragged text keeps its usual way into the field
  e.preventDefault();
  dragging.value = true;
}
function onDragLeave(e: DragEvent) {
  if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) dragging.value = false;
}
function onDrop(e: DragEvent) {
  dragging.value = false;
  if (!carriesFiles(e) || (!store.selected && !props.draft)) return;
  e.preventDefault();
  void addFiles([...(e.dataTransfer?.files ?? [])]);
}

// ---- dictation (lib/dictation.ts): the text comes into the field, and is sent at once when the person ended by sending
const speaking = dictation.phase;
const offerSpeech = ref(false); // the speech model is not on the daemon's machine yet: said when the microphone is asked for
const hears = canRecord();
/** Into the field where it was started, at the caret; into its kept text when another one is on screen by then. */
function putSpoken(k: string, said: string) {
  const el = area.value;
  if (k !== key.value || !el) return keepSpoken(k, said);
  const s = spoken(el.value.slice(0, el.selectionStart), said, el.value.slice(el.selectionEnd));
  // Not while the person has moved on to something else: what they type there would land here, and Enter would send it.
  const free = document.activeElement === el || !document.activeElement || document.activeElement === document.body || !!document.activeElement.closest("[data-mic]");
  // and on a touch screen, focusing the field would bring the keyboard over what was just written
  // what was already said is written even on a lost connection: it would be gone otherwise
  if (free && !touch && !cut.value) return insert(s);
  el.setRangeText(s, el.selectionStart, el.selectionEnd, "end");
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
/** What is being said, drawn in the field where it will go: the field itself only gets it at the end, in one step that undo takes back. */
const live = computed(() => (dictatedFor.value === key.value ? dictation.live.value : ""));
const liveAround = ref({ before: "", after: "" });
const liveBox = ref<HTMLElement>();
watch([live, text], async () => {
  const el = area.value;
  if (!live.value || !el) return;
  liveAround.value = { before: el.value.slice(0, el.selectionStart), after: el.value.slice(el.selectionEnd) };
  await nextTick();
  const box = liveBox.value, end = box?.querySelector<HTMLElement>("[data-live]");
  if (box && end) box.scrollTop = end.offsetTop + end.offsetHeight - box.clientHeight; // the last words stay in sight
}, { flush: "post" });
function dictate() {
  if (speaking.value === "listening" || speaking.value === "asking") return void (midSpeech.value && dictation.finish());
  if (store.speech?.is !== "ready") return void (offerSpeech.value = !offerSpeech.value);
  offerSpeech.value = false;
  const k = key.value;
  dictatedFor.value = k;
  void dictation.start((said, send) => {
    putSpoken(k, said);
    if (send && k === key.value) submit();
  });
}
// a tap starts it and another ends it; held, it ends when let go
const HELD_MS = 500;
let pressed = 0;
function pressMic(e: PointerEvent) {
  if (e.button) return;
  const was = speaking.value;
  dictate();
  pressed = (was === "off" || was === "failed") && (speaking.value as string) === "asking" ? Date.now() : 0;
  if (!pressed) return;
  // on the page: the button is not there any more while one speaks
  window.addEventListener("pointerup", releaseMic, { once: true });
  window.addEventListener("pointercancel", releaseMic, { once: true });
}
function releaseMic() {
  window.removeEventListener("pointerup", releaseMic);
  window.removeEventListener("pointercancel", releaseMic);
  if (pressed && Date.now() - pressed > HELD_MS) dictation.finish();
  pressed = 0;
}
let onScreen = true;
function speechKey(e: KeyboardEvent) {
  if (!onScreen || !canSpeak.value || e.repeat || e.altKey || !e.shiftKey || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "d") return;
  e.preventDefault();
  if (cut.value && (speaking.value === "off" || speaking.value === "failed")) return; // nothing new is started on a lost connection
  dictate();
}
const canSpeak = computed(() => hears && !!store.speech && store.speech.is !== "unsupported" && (!!store.selected || !!props.draft));
/** Never a microphone left on behind something else: what was said so far is written where it was said. */
const leaveMic = () => dictation.finish();
watch(key, leaveMic);
onMounted(() => window.addEventListener("keydown", speechKey));
onActivated(() => void (onScreen = true));
onDeactivated(() => (leaveMic(), void (onScreen = false)));
onBeforeUnmount(() => (leaveMic(), releaseMic(), window.removeEventListener("keydown", speechKey)));

// ---- large pastes stay one token in the field (lib/pastefold.ts)
function onPaste(e: ClipboardEvent) {
  // a screenshot or a copied file; a copy from an office app also carries a picture of itself, but its text is what was meant
  const files = [...(e.clipboardData?.files ?? [])];
  if (files.length && !e.clipboardData?.types.includes("text/html")) {
    e.preventDefault();
    void addFiles(files);
    return;
  }
  const raw = e.clipboardData?.getData("text/plain");
  if (!raw) return;
  const s = normalizePaste(raw);
  if (!isLargePaste(s)) return;
  e.preventDefault();
  const n = nextPasteId(entry.value.pastes);
  const lines = lineCount(s);
  const label = lines > PASTE_MAX_LINES ? t("composer.pastedLines", { n, count: lines }) : t("composer.pastedChars", { n, count: s.length });
  entry.value.pastes.push({ id: n, token: `[${label}]`, text: s });
  if (s.length > PASTE_STORE_MAX) toast.warning(t("composer.pasteNotStored"));
  insert(`[${label}]`);
}
const pastes = computed(() => livePastes(text.value, entry.value.pastes));
function expandPaste(p: Paste) {
  const at = text.value.indexOf(p.token);
  if (at !== -1) replace(at, at + p.token.length, p.text);
}
function removePaste(p: Paste) {
  const at = text.value.indexOf(p.token);
  if (at !== -1) replace(at, at + p.token.length, "");
}
</script>

<template>
  <div ref="root" class="px-3 pb-2 pt-1">
    <LinkNotice class="mx-auto mb-1.5 max-w-3xl px-2" />
    <ul v-if="store.queue.length && !draft" class="mx-auto mb-1 max-w-3xl space-y-0.5" :aria-label="t('composer.queueLabel')">
      <li v-for="(q, i) in store.queue" :key="q.id" class="flex items-center gap-1.5 rounded-lg border border-dashed bg-card/30 px-2 py-1 text-[0.75rem] text-muted-foreground">
        <span class="shrink-0 tabular-nums">{{ i + 1 }}</span>
        <span class="min-w-0 flex-1 truncate text-foreground/80" :title="q.text">{{ q.text }}</span>
        <span v-if="q.attachments?.length" class="inline-flex shrink-0 items-center gap-0.5" :title="q.attachments.map((a) => a.name).join(', ')"><Paperclip class="size-3" />{{ t("composer.queuedAttachments", { count: q.attachments.length }) }}</span>
        <span v-if="q.by" class="shrink-0">{{ store.userName(q.by) }}</span>
        <button v-if="i > 0" type="button" class="rounded p-0.5 hover:bg-accent" :title="t('composer.moveFirst')" @click="store.moveQueued(q.id, 0)"><ChevronsUp class="size-3.5" /></button>
        <button type="button" class="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-foreground/80 hover:bg-accent hover:text-foreground" :title="t('composer.sendNowHint')" @click="store.sendQueuedNow(q.id)"><SendHorizontal class="size-3" />{{ t("composer.sendNow") }}</button>
        <button type="button" class="shrink-0 rounded p-1 hover:bg-accent hover:text-red-300" :title="t('composer.removeFromQueue')" :aria-label="t('composer.removeFromQueue')" @click="store.cancelQueued(q.id)"><Trash2 class="size-3.5" /></button>
      </li>
    </ul>
    <div :class="cn('relative mx-auto max-w-3xl rounded-xl border bg-card/60 px-2 pb-1 pt-1.5 focus-within:ring-1 focus-within:ring-ring', cut && 'opacity-70')" @dragenter="onDrag" @dragover="onDrag" @dragleave="onDragLeave" @drop="onDrop">
      <div v-if="dragging" class="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-xl border-2 border-dashed border-primary/60 bg-primary/10 text-[0.8125rem] text-foreground">{{ t("composer.dropHere") }}</div>
      <ul v-if="attached.length" class="flex flex-wrap gap-1.5 px-1 pb-1.5 pt-1" :aria-label="t('composer.attachments')">
        <li v-for="a in attached" :key="a.key" class="relative">
          <img v-if="a.kind === 'image'" :src="thumb(a)" :alt="a.name" :title="`${a.name} · ${sizeLabel(a.size)}`" class="size-14 rounded-lg border object-cover" />
          <span v-else class="inline-flex h-14 max-w-48 items-center gap-1.5 rounded-lg border bg-muted/40 pl-2 pr-6 text-[0.75rem]" :title="a.name">
            <FileText class="size-4 shrink-0 text-muted-foreground" />
            <span class="min-w-0"><span class="block truncate">{{ a.name }}</span><span class="block text-[0.6875rem] text-muted-foreground">{{ sizeLabel(a.size) }}</span></span>
          </span>
          <button type="button" class="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full border bg-background text-muted-foreground shadow hover:text-foreground" :title="t('composer.removeAttachment', { name: a.name })" :aria-label="t('composer.removeAttachment', { name: a.name })" @click="removeAttachment(a)"><X class="size-3" /></button>
        </li>
      </ul>
      <!-- the `/` and `@` menus open above the field -->
      <div v-if="menu" class="absolute inset-x-0 bottom-full z-30 mb-1 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl">
        <div class="flex items-center justify-between px-2.5 pb-1 pt-0.5 text-[0.6875rem] text-muted-foreground">
          <span>{{ menu.kind === "command" ? t("composer.commands") : t(draft ? "composer.filesDraft" : "composer.files") }}</span>
          <span v-if="!touch">{{ t("composer.menuKeys") }}</span>
        </div>
        <div id="composer-menu" ref="menuList" role="listbox" class="max-h-60 overflow-y-auto" :aria-label="menu.kind === 'command' ? t('composer.commands') : t('composer.files')">
          <template v-if="menu.kind === 'command'">
            <button
              v-for="(c, i) in commandRows"
              :id="`composer-opt-${i}`"
              :key="c.name"
              type="button"
              role="option"
              :aria-selected="i === active"
              :class="cn('flex w-full items-start gap-2.5 rounded-lg px-2.5 py-1 text-left', i === active ? 'bg-accent' : 'hover:bg-accent/60')"
              @mousedown.prevent
              @mousemove="active = i"
              @click="choose(i)"
            >
              <Slash class="mt-1 size-3.5 shrink-0 text-muted-foreground" />
              <span class="min-w-0 flex-1">
                <span class="block font-mono text-[0.8125rem] leading-5">/{{ c.name }}<span v-if="c.hint" class="ml-1.5 text-muted-foreground">{{ c.hint }}</span></span>
                <span v-if="c.description" class="block truncate text-[0.6875rem] leading-4 text-muted-foreground">{{ c.description }}</span>
              </span>
            </button>
          </template>
          <template v-else>
            <button
              v-for="(f, i) in fileRows"
              :id="`composer-opt-${i}`"
              :key="f"
              type="button"
              role="option"
              :aria-selected="i === active"
              :class="cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-1 text-left', i === active ? 'bg-accent' : 'hover:bg-accent/60')"
              @mousedown.prevent
              @mousemove="active = i"
              @click="choose(i)"
            >
              <FileText class="size-3.5 shrink-0 text-muted-foreground" />
              <span class="min-w-0 truncate font-mono text-[0.75rem] leading-5"><span class="text-foreground">{{ baseName(f) }}</span><span class="ml-2 text-muted-foreground">{{ dirName(f) }}</span></span>
            </button>
          </template>
          <p v-if="!rowCount" class="px-2.5 py-1 text-[0.75rem] text-muted-foreground">{{ menuEmpty }}</p>
        </div>
      </div>
      <div class="relative grid grid-cols-[minmax(0,1fr)]">
      <!-- what is being said, as it is written down: over the field, whose own text shows through this copy -->
      <div v-if="live" ref="liveBox" class="pointer-events-none relative max-h-56 overflow-hidden whitespace-pre-wrap break-words px-1.5 py-0.5 text-[0.8125rem] leading-5 [grid-area:1/1]" aria-hidden="true">{{ liveAround.before }}<span data-live class="text-foreground/60">{{ spoken(liveAround.before, live, liveAround.after) }}</span>{{ liveAround.after }}</div>
      <!-- the suggestion is drawn over the empty field; a touch screen gets a button right after the text -->
      <div v-if="suggestion && !text && !midSpeech" class="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1 px-1.5 py-0.5 text-[0.8125rem] leading-5">
        <span class="min-w-0 truncate text-foreground/60">{{ suggestion }}</span>
        <button v-if="touch" type="button" class="pointer-events-auto grid h-6 w-9 shrink-0 place-items-center rounded-full border text-muted-foreground hover:bg-accent hover:text-foreground" :title="t('composer.takeSuggestion')" :aria-label="t('composer.takeSuggestion')" @click="takeAndFocus"><ChevronRight class="size-3.5" /></button>
      </div>
      <!-- what a chosen command expects, right after it -->
      <div v-if="commandHint" class="pointer-events-none absolute inset-x-0 top-0 whitespace-pre-wrap break-words px-1.5 py-0.5 text-[0.8125rem] leading-5" aria-hidden="true"><span class="invisible">{{ text }}</span><span class="text-muted-foreground">{{ commandHint }}</span></div>
      <textarea
        ref="area"
        v-model="text"
        data-composer
        rows="1"
        :class="cn('block max-h-56 w-full resize-none bg-transparent px-1.5 py-0.5 text-[0.8125rem] leading-5 outline-none [grid-area:1/1] placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-muted-foreground disabled:opacity-50', live && 'text-transparent caret-transparent placeholder:text-transparent', cut && 'cursor-not-allowed opacity-60')"
        :placeholder="placeholder"
        :disabled="!store.selected && !draft"
        :readonly="cut"
        :enterkeyhint="isMobile || touch ? 'enter' : 'send'"
        aria-autocomplete="list"
        :aria-controls="menu ? 'composer-menu' : undefined"
        :aria-expanded="menu ? true : undefined"
        :aria-activedescendant="menu && rowCount ? `composer-opt-${active}` : undefined"
        @keydown="onKeydown"
        @beforeinput="onBeforeInput"
        @input="onInput"
        @paste="onPaste"
        @keyup="syncCaret"
        @click="syncCaret"
        @focus="syncCaret"
        @blur="dropBlanks"
      />
      </div>
      <ul v-if="pastes.length" class="flex flex-wrap gap-1 px-1 pb-0.5 pt-1" :aria-label="t('composer.pastes')">
        <li v-for="p in pastes" :key="p.id" class="inline-flex h-6 max-w-full items-center gap-1 rounded-full border bg-muted/40 pl-2 pr-0.5 text-[0.6875rem] text-muted-foreground">
          <ClipboardList class="size-3 shrink-0" />
          <span class="truncate">{{ p.token.slice(1, -1) }}</span>
          <button type="button" class="rounded-full p-0.5 hover:bg-accent hover:text-foreground" :title="t('composer.expandPaste')" :aria-label="t('composer.expandPaste')" @click="expandPaste(p)"><Maximize2 class="size-3" /></button>
          <button type="button" class="rounded-full p-0.5 hover:bg-accent hover:text-foreground" :title="t('composer.removePaste')" :aria-label="t('composer.removePaste')" @click="removePaste(p)"><X class="size-3" /></button>
        </li>
      </ul>
      <DictationBar v-if="midSpeech || speaking === 'failed' || (offerSpeech && canSpeak)" :active="midSpeech" :offer="offerSpeech" @close="offerSpeech = false" />
      <!-- beside a wide pane there is not room for everything on one line: the right part goes under, nothing is cut -->
      <div v-show="!midSpeech" class="flex min-w-0 items-center gap-0.5 md:flex-wrap">
        <button
          type="button"
          :class="cn('grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none', !(can.images || can.files) && 'opacity-40')"
          :disabled="cut || !(can.images || can.files) || (!store.selected && !draft)"
          :title="attachTitle"
          :aria-label="attachTitle"
          data-attach
          @click="picker?.click()"
        >
          <Paperclip class="size-3.5" />
        </button>
        <input ref="picker" type="file" multiple class="hidden" :accept="accept" @change="pick" />
        <kbd v-if="suggestion && !text && !touch" class="mr-1 rounded border px-1 text-[0.625rem] leading-4 text-muted-foreground">{{ t("composer.tabToAccept") }}</kbd>
        <slot name="left">
          <SessionOptions v-if="store.selected" part="left" />
          <AgentMap v-if="store.selected" />
        </slot>
        <div class="ml-auto flex shrink-0 items-center gap-0.5">
          <slot name="right">
            <SessionOptions v-if="store.selected" ref="modes" part="right" />
            <UsageChip v-if="store.selected" />
          </slot>
          <button
            v-if="store.speech && store.speech.is !== 'unsupported'"
            type="button"
            class="ml-1 grid size-6 shrink-0 touch-none select-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
            :disabled="cut || !canSpeak || (speaking !== 'off' && speaking !== 'failed')"
            :title="hears ? t('dictation.title', { keys: isMac ? '⇧⌘D' : 'Ctrl+Shift+D' }) : t('dictation.insecure')"
            :aria-label="hears ? t('dictation.label') : t('dictation.insecure')"
            data-mic
            @pointerdown="pressMic"
            @contextmenu.prevent
            @click="$event.detail === 0 && dictate()"
          >
            <Mic class="size-3.5" />
          </button>
          <button
            v-if="stoppable && !draft"
            type="button"
            class="ml-1 grid size-6 place-items-center rounded-md bg-foreground text-background hover:opacity-90"
            :title="t('composer.interrupt')"
            :aria-label="t('composer.interrupt')"
            @click="store.cancel()"
          >
            <Square class="size-3 fill-current" />
          </button>
          <button
            type="button"
            :class="cn('ml-1 grid size-6 place-items-center rounded-md bg-primary text-primary-foreground transition-opacity', !sendable && 'opacity-40')"
            :disabled="!sendable"
            :title="isMobile || touch ? t('composer.sendPhone') : t('composer.send')"
            :aria-label="isMobile || touch ? t('composer.sendPhone') : t('composer.send')"
            @click="submit"
          >
            <ArrowUp class="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
