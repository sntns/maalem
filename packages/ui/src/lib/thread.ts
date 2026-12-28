import { ref } from "vue";
import { activePanel } from "@/lib/activity";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { useMaalem } from "@/stores/maalem";

/** The message the thread brings into view and outlines (a link of the transcript, a notification); empty for none. */
export const threadFocus = ref("");
/** Bumped on every ask, so asking again for the same message brings it back into view. */
export const threadAsk = ref(0);

/** Opens the shared thread of messages between sessions, on one message when given. */
export function openThread(id = "") {
  const store = useMaalem();
  threadFocus.value = id;
  threadAsk.value++;
  if (isMobile.value) {
    activePanel.value = "messages";
    // a phone shows the panel as its list page, which is the session view's
    store.view = { kind: "session" };
    mobileDetail.value = false;
    return;
  }
  store.view = { kind: "messages" };
}
