import { Eye, GitCompareArrows, Globe, Images, MessagesSquare, Monitor, Send, Server, Smartphone, SquareTerminal, type LucideIcon } from "@lucide/vue";
import { computed } from "vue";
import { t } from "@/i18n";
import * as L from "@/lib/editorlayout";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { previewEntries, previewSub } from "@/lib/preview";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** The views of the selected session, as one flat list: Transcript, Review, then the Aperçu sub-views. */
export type SessionView = { key: string; panel: L.Panel; sub?: string; label: string; icon: LucideIcon };
const SUB_ICONS: Record<string, LucideIcon> = { services: Server, web: Globe, api: Send, artifacts: Images, "ext:android:android": Smartphone, "ext:terminal:terminal": SquareTerminal, "ext:vm:vm": Monitor };
export const previewView = (e: { key: string; label: string }): SessionView => ({ key: `preview:${e.key}`, panel: "preview", sub: e.key, label: e.label, icon: SUB_ICONS[e.key] ?? Eye });
export const sessionViews = computed<SessionView[]>(() => {
  const store = useMaalem();
  return [
  { key: "transcript", panel: "transcript", label: t("session.transcript"), icon: MessagesSquare },
  // with turns left to read, the chip says how many (a phone has no header button)
  { key: "review", panel: "review", label: store.unseenTurns.length && !store.selected?.reviewOf ? t("sessionHeader.unread", { count: store.unseenTurns.length }) : t("session.review"), icon: GitCompareArrows },
  ...previewEntries.value.map(previewView),
  ];
});

/** Which view is on screen: the pane's when it shows one, else the Transcript (null when another page or a file is). */
export function shownPanel(): L.Panel | null {
  const store = useMaalem();
  if (store.view.kind !== "session") return null;
  const t = useEditor().shownTab;
  if (!t) return "transcript";
  return t.kind === "panel" ? t.panel : null;
}
/** The turn the Review shows right now (it is on screen, on one turn), so its card in the Transcript can be brought into view. */
export function reviewedTurn(): number | undefined {
  if (shownPanel() !== "review") return undefined;
  const store = useMaalem(), s = store.reviewScope;
  // as the Review reads it: a turn scope without a seq shows the last turn
  return s.scope === "turn" ? s.seq ?? store.turns.at(-1)?.seq : undefined;
}
export function isShown(v: SessionView): boolean {
  // beside an open pane the Transcript is still on screen, except on a phone (one thing at a time) or behind a maximized pane
  if (v.panel === "transcript") return useMaalem().view.kind === "session" && (isMobile.value ? !useEditor().shownTab : !useEditor().view.maximized);
  return shownPanel() === v.panel && (v.panel !== "preview" || previewSub.value === v.sub);
}

/**
 * Opens the Review on a turn of the selected session: `seq`, or where the review opens by itself (its first turn not
 * read yet, `defaultReviewTarget`). The choice is kept for the session until the next time.
 */
export function openTurn(seq?: number) {
  const store = useMaalem();
  if (!store.selectedId) return;
  store.setReviewScope(seq !== undefined ? { scope: "turn", seq } : { ...store.defaultReviewTarget });
  useEditor().openPanel("review"); // also brings the session page to the front
  mobileDetail.value = true;
}

/** Opens the Review on everything the default branch does not have yet (the session's changes, not one turn). */
export function openChanges() {
  const store = useMaalem();
  if (!store.selectedId) return;
  store.setReviewScope({ scope: "pending" });
  useEditor().openPanel("review");
  mobileDetail.value = true;
}

export function openView(v: SessionView) {
  const store = useMaalem();
  if (!store.selectedId) return;
  if (v.panel === "review") return isShown(v) ? useEditor().openPanel("review") : openTurn(); // already shown: what it shows stays
  if (v.sub) previewSub.value = v.sub;
  useEditor().openPanel(v.panel); // also brings the session page to the front
  mobileDetail.value = true;
}
