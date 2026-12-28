import { CircleCheck, Eye, FolderTree, GitCompareArrows, GitPullRequest, Globe, Images, MessagesSquare, Monitor, Send, Server, Smartphone, SquareTerminal, type LucideIcon } from "@lucide/vue";
import type { CiState } from "@maalem/protocol";
import { computed, shallowRef } from "vue";
import { t } from "@/i18n";
import type { ChecksState } from "@/lib/checkstate";
import { countChanges } from "@/lib/diff";
import * as L from "@/lib/editorlayout";
import { isMobile, mobileDetail } from "@/lib/mobile";
import { addedPreviewKeys, morePreviewEntries, previewSub, rowPreviewEntries } from "@/lib/preview";
import { openPulls, pullTab } from "@/lib/pullrequests";
import { codeTarget, reviewEntry } from "@/lib/turns";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** What a tab says beside its name, in the colour of what it means: to read, waiting on the person, failed, good, or only a fact. */
export type TabTone = "read" | "wait" | "bad" | "good" | "quiet";
export interface TabState { text: string; tone: TabTone; /** A sign after the text, or in its place. */ mark?: CiState; /** What the sign means. */ title?: string }
export const TAB_TONE: Record<TabTone, string> = { read: "text-sky-400", wait: "text-amber-300", bad: "text-red-400", good: "text-emerald-400", quiet: "text-muted-foreground" };
/** The views of the selected session, as one flat list: the row of tabs (`SessionTabs.vue`), a phone's chips, the palette. */
export type SessionView = {
  key: string; panel: L.Panel; sub?: string; label: string; icon: LucideIcon; state?: TabState;
  /** Lines added and removed, in place of a state. */
  counts?: { adds: number; dels: number };
  /** The longest states it may have in this workspace: their room is kept, so that no tab goes to "More" when the state changes. */
  longest?: string[];
  /** In the row only because the session's agent asked for it. */
  asked?: boolean;
};
const SUB_ICONS: Record<string, LucideIcon> = { services: Server, web: Globe, api: Send, artifacts: Images, "ext:android:android": Smartphone, "ext:terminal:terminal": SquareTerminal, "ext:vm:vm": Monitor };
function previewView(e: { key: string; label: string }): SessionView {
  const view: SessionView = { key: `preview:${e.key}`, panel: "preview", sub: e.key, label: e.label, icon: SUB_ICONS[e.key] ?? Eye };
  if (addedPreviewKeys.value.includes(e.key)) view.asked = true;
  if (e.key !== "services") return view;
  const running = useMaalem().previewStates[useMaalem().selectedId ?? ""]?.running ?? 0;
  return { ...view, longest: [t("sessionTabs.running", { count: 88 })], ...(running ? { state: { text: t("sessionTabs.running", { count: running }), tone: "quiet" } } : {}) };
}

/** What a session's checks come to, in words; nothing when they never ran. */
export function checksSaid(c: ChecksState | undefined): TabState | undefined {
  if (!c || c.is === "none") return undefined;
  if (c.is === "failed") return { text: t("sessionTabs.checksFailed", { count: c.count }), tone: "bad" };
  return { text: t(`sessionTabs.checks.${c.is}`), tone: c.is === "passed" ? "good" : "quiet" };
}

const NO_DIFF: { diff: string }[] = [];
/** Where the Code tab goes, and what it says beside its name. */
const codeView = computed<SessionView>(() => {
  const store = useMaalem();
  const base = { key: "review", panel: "review", label: t("sessionTabs.code"), icon: GitCompareArrows, longest: [t("sessionTabs.toReview", { count: 88 }), "+88888 −88888"] } satisfies SessionView;
  const totals = countChanges(store.diffs[store.selectedId ?? ""] ?? NO_DIFF);
  const entry = reviewEntry({ unread: store.unseenTurns.length, reviewer: !!store.selected?.reviewOf, ...totals });
  return entry.kind === "unread" ? { ...base, state: { text: t("sessionTabs.toReview", { count: entry.count }), tone: "read" } } : { ...base, ...(entry.adds || entry.dels ? { counts: { adds: entry.adds, dels: entry.dels } } : {}) };
});
/** The code and what serves to judge it, always in the row: what one reads, the files, the checks, the pull request (a reviewer's session delivers nothing). */
export const proofViews = computed<SessionView[]>(() => {
  const store = useMaalem();
  const checks = store.selected ? checksSaid(store.checkStateOf(store.selected)) : undefined;
  const pull = pullTab(store.selected);
  return [
    codeView.value,
    { key: "files", panel: "files", label: t("session.files"), icon: FolderTree },
    { key: "checks", panel: "checks", label: t("sessionTabs.checksTitle"), icon: CircleCheck, ...(store.wsChecks.length ? { longest: [t("sessionTabs.checksFailed", { count: 88 }), ...(["passed", "running", "stale"] as const).map((k) => t(`sessionTabs.checks.${k}`))] } : {}), ...(checks ? { state: checks } : {}) },
    ...(store.selected?.reviewOf ? [] : [{ key: "delivery", panel: "delivery", label: t(openPulls(store.selected).length > 1 ? "sessionTabs.pullRequests" : "sessionTabs.pullRequest"), icon: GitPullRequest, ...(pull ? { state: pull } : {}) } satisfies SessionView]),
  ];
});
/** The views in the row, then those only named in "More": the workspace's choice and what the agent asked for, never what happens to run. */
export const rowViews = computed<SessionView[]>(() => [...proofViews.value, ...rowPreviewEntries.value.map(previewView)]);
export const moreViews = computed<SessionView[]>(() => morePreviewEntries.value.map(previewView));
export const transcriptView = computed<SessionView>(() => ({ key: "transcript", panel: "transcript", label: t("session.transcript"), icon: MessagesSquare }));

/** Which view is on screen: the pane's when it shows one, else the Transcript (null when another page or a file is). */
export function shownPanel(): L.Panel | null {
  const store = useMaalem();
  if (store.view.kind !== "session") return null;
  const t = useEditor().shownTab;
  if (!t) return "transcript";
  return t.kind === "panel" ? t.panel : null;
}
/** The turn the Review shows right now (it is on screen, on one turn): its card is outlined in the Transcript. */
export function reviewedTurn(): number | undefined {
  if (shownPanel() !== "review") return undefined;
  const store = useMaalem(), s = store.reviewScope;
  // as the Review reads it: a turn scope without a seq shows the last turn
  return s.scope === "turn" ? s.seq ?? store.turns.at(-1)?.seq : undefined;
}
export function isShown(v: SessionView): boolean {
  // beside an open pane the Transcript is still on screen, except on a phone (one thing at a time) or behind a maximized pane
  if (v.panel === "transcript") return useMaalem().view.kind === "session" && (isMobile.value ? !useEditor().shownTab : !useEditor().view.maximized);
  // an open file belongs to the files
  if (v.panel === "files" && useMaalem().view.kind === "session" && useEditor().shownTab?.kind === "file") return true;
  return shownPanel() === v.panel && (v.panel !== "preview" || previewSub.value === v.sub);
}

/** The turn a person last went to by name (‹ ›, the row of turns, a card, a comment's link): the Transcript brings its card into view. */
export const turnAsked = shallowRef<{ seq: number }>();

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
  if (seq !== undefined) turnAsked.value = { seq };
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
  const editor = useEditor();
  if (!store.selectedId) return;
  if (v.panel === "review") {
    const to = codeTarget({ unread: store.unseenTurns.map((x) => x.seq), reviewer: !!store.selected?.reviewOf, ...(store.reviewLeft ? { left: store.reviewLeft } : {}) });
    if (to === "unread") return openTurn();
    if (to === "changes") return openChanges();
  }
  if (v.sub) previewSub.value = v.sub;
  if (v.panel === "files") editor.openFiles();
  else editor.openPanel(v.panel); // also brings the session page to the front
  mobileDetail.value = true;
}

/** A click on a tab: its view, or the pane put away when it is the one on screen. */
export function toggleView(v: SessionView) {
  if (isShown(v)) useEditor().closePane();
  else openView(v);
}
