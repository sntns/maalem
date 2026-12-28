import { reactive, ref } from "vue";
import { activePanel, showSidePanel } from "@/lib/activity";
import { panelFits } from "@/lib/layout";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { paletteAsked } from "@/lib/palette";
import { useMaalem } from "@/stores/maalem";

/** The form for a new session: in the list of sessions on a phone, on top of the Workspace panel on a desktop; opened from several places. */
export const newSessionOpen = ref(false);
/** Shows every session: their own page on a phone, the palette on a desktop (the rail and the header's menu show them too). */
export function showSessions() {
  if (isMobile.value) {
    mobileDetail.value = false;
    activePanel.value = "sessions";
    return;
  }
  paletteAsked.value = "sessions";
}
export function askNewSession() {
  newSessionOpen.value = true;
  if (isMobile.value) return showSessions();
  // from a page the side panel does not go with (settings, usage…), back to the session page, as `activate` does
  const store = useMaalem();
  if (!panelFits(store.view.kind)) store.view = { kind: "session" };
  activePanel.value = "explorer";
  showSidePanel();
}

/** First prompts being written, by task ("" = none): closing the form does not lose them. */
export const drafts = reactive<Record<string, string>>({});
