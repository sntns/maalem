import { reactive, ref } from "vue";
import { activePanel, showSidePanel } from "@/lib/activity";
import { panelFits, panelPart } from "@/lib/layout";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { useMaalem } from "@/stores/maalem";

/** The form for a new session, in the list of sessions; opened from several places. */
export const newSessionOpen = ref(false);
/** Shows the list of sessions: the side panel, or its own page on a phone. */
export function showSessions() {
  if (isMobile.value) {
    mobileDetail.value = false;
    activePanel.value = "sessions";
    return;
  }
  // from a page the side panel does not go with (settings, usage…), back to the session page, as `activate` does
  const store = useMaalem();
  if (!panelFits(store.view.kind)) store.view = { kind: "session" };
  activePanel.value = "explorer";
  panelPart.value = "sessions";
  showSidePanel();
}
export function askNewSession() {
  showSessions();
  newSessionOpen.value = true;
}

/** First prompts being written, by task ("" = none): closing the form does not lose them. */
export const drafts = reactive<Record<string, string>>({});
