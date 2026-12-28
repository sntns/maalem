import { reactive, ref, watch } from "vue";
import { activePanel } from "@/lib/activity";
import { parseKnown } from "@/lib/draftoptions";
import { composerDraft, newSessionTask, storeDraft } from "@/lib/composerdraft";
import { spoken } from "@/lib/dictation";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { paletteAsked } from "@/lib/palette";
import { startingOptions, type ConfigOption } from "@/lib/sessionmeta";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** Shows every session: their own page on a phone, the palette on a desktop (the left column lists them too). */
export function showSessions() {
  if (isMobile.value) {
    mobileDetail.value = false;
    activePanel.value = "sessions";
    return;
  }
  paletteAsked.value = "sessions";
}

/** The task the session being written is for ("" = none), chosen where "new session" was asked. */
export const draftTask = ref("");
/** Opens the new-session view (`NewSessionView.vue`) where the transcript is: nothing starts before the first message is sent. */
export function askNewSession(taskId = "") {
  draftTask.value = taskId;
  const store = useMaalem();
  store.startDraft();
  useEditor().openPanel("transcript");
}

/** First prompts being written, by task ("" = none): leaving the view does not lose them. */
export const drafts = reactive<Record<string, string>>({});

/** Adds what was dictated to the text kept for `key`, whose composer is no longer on screen. */
export function keepSpoken(key: string, said: string) {
  const kept = composerDraft(key);
  const task = newSessionTask(key);
  const before = (task === undefined ? undefined : drafts[task]) ?? kept.text; // the new-session view's own copy leads
  const text = before + spoken(before, said, "");
  kept.text = text;
  if (task !== undefined) drafts[task] = text;
  storeDraft(key, true);
}

// What each agent offered when one of its sessions on screen was made, with its own starting values: a new session shows it before its
// agent runs (lib/draftoptions.ts). Not that session's later choices: a model picked once must not follow every new session.
const KNOWN_KEY = "maalem.agentOptions";
function readKnown(): Record<string, ConfigOption[]> {
  try {
    return parseKnown(localStorage.getItem(KNOWN_KEY));
  } catch {
    return {}; // storage refused
  }
}
export const knownOptions = ref<Record<string, ConfigOption[]>>(readKnown());
/** Keeps the starting options of the session on screen, by agent. Called once from `App.vue` (the store needs pinia). */
export function watchAgentOptions() {
  const store = useMaalem();
  watch(
    () => [store.selected?.agent, store.selectedId ? startingOptions(store.events[store.selectedId] ?? []) : undefined] as const,
    ([agent, options]) => {
      if (!agent || !options?.length) return;
      const kept = JSON.stringify(options);
      if (JSON.stringify(knownOptions.value[agent] ?? []) === kept) return;
      knownOptions.value = { ...knownOptions.value, [agent]: JSON.parse(kept) as ConfigOption[] };
      try {
        localStorage.setItem(KNOWN_KEY, JSON.stringify(knownOptions.value));
      } catch {
        /* storage full or refused: the options are only a convenience */
      }
    },
    { immediate: true },
  );
}
