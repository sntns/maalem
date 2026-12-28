import { shown } from "@/lib/frames";
import { watch } from "vue";
import { isMobile } from "@/lib/mobile";
import { openTurn } from "@/lib/sessionviews";
import { offerReview } from "@/lib/turns";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * Opens the Review by itself when the agent hands back with turns to read (turn-by-turn review). The rule is `offerReview`
 * (lib/turns.ts, tested); this only gathers what it needs and acts. Asked again whenever a turn ends, a session's state, queue or
 * inbox changes, the page or the selection changes, and when the person comes back to the window. Called once, from App.vue.
 */
/** The composer has text: the person is writing to the agent. */
const composerHasText = () => !!(document.querySelector("textarea[data-composer]") as HTMLTextAreaElement | null)?.value.trim();
/** How long a hand-back must hold before the Review opens. */
const SETTLE_MS = 800;

export function watchTurnReview() {
  const store = useMaalem();
  const editor = useEditor();
  const pending = new Set<string>();
  const check = (id: string, live: number) => {
    const s = store.sessions.find((x) => x.id === id);
    if (!s) return "none";
    const onScreen = id === store.selectedId && store.view.kind === "session";
    const turn = onScreen ? store.turns.find((t) => t.seq === live) : undefined;
    return offerReview({
      liveTurn: live,
      offeredUpTo: store.turnOffered[id] ?? 0,
      state: s.state,
      queued: s.queued,
      inboxPending: s.inboxPending,
      reviewer: !!s.reviewOf,
      byOther: !!turn?.by && turn.by !== store.me?.id,
      enabled: store.setting<boolean>("review.autoOpen") !== false,
      // the turn just handed back, not an older one already passed over: a reply that wrote nothing opens nothing
      liveToRead: onScreen && store.unseenTurns.some((t) => t.seq === live),
      mobile: isMobile.value,
      onScreen,
      paneFree: !editor.view.open, // an open pane (the Review included) is left as it is
      typing: composerHasText(),
      visible: shown.value && document.visibilityState === "visible" && document.hasFocus(),
    });
  };
  const decide = () => {
    for (const [id, live] of Object.entries(store.liveTurn)) {
      if (live <= (store.turnOffered[id] ?? 0)) continue; // decided already: nothing to gather
      const verdict = check(id, live);
      if (verdict === "skip") store.markOffered(id, live);
      // the session list and the events travel apart: open only if it still holds a moment later (the next turn may be starting)
      if (verdict === "open" && !pending.has(id)) {
        pending.add(id);
        setTimeout(() => {
          pending.delete(id);
          if (check(id, live) === "open") {
            openTurn(); // never maximized, focus left where it is
            store.markOffered(id, live);
          }
        }, SETTLE_MS);
      }
    }
  };
  watch(() => [store.liveTurn, store.sessions, store.selectedId, store.view.kind, store.unseenTurns.length, shown.value], decide, { deep: true });
  addEventListener("focus", decide);
  // the composer emptied without sending: what waited for it may open now
  document.addEventListener("input", (e) => (e.target as HTMLElement | null)?.matches?.("textarea[data-composer]") && decide(), true);
  document.addEventListener("visibilitychange", decide);
}
