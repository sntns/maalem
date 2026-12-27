import { Copy, ExternalLink, GitBranch, GitCompareArrows, History, Link2, Pencil, Play, Square, SquareTerminal, Swords, Trash2 } from "@lucide/vue";
import type { SessionSummary } from "@maalem/protocol";
import { t } from "@/i18n";
import { copyText, type MenuItem } from "@/lib/contextmenu";
import { linksOpen } from "@/lib/history";
import { isMobile } from "@/lib/mobile";
import { openChanges } from "@/lib/sessionviews";
import { useMaalem } from "@/stores/maalem";

/**
 * What one can do with a session: one list for its line in the session list (`list`, which opens it first) and for the "⋯" of its
 * page (`page`: the header shows Resume already, unless `resume` asks for it, as a phone's page does; a phone's page has no links strip).
 */
export function sessionMenu(s: SessionSummary, o: { where: "list" | "page"; resume?: boolean; picked?: (id: string) => void }): (MenuItem | false | undefined)[] {
  const store = useMaalem();
  const page = o.where === "page";
  const pick = () => {
    store.select(s.id);
    o.picked?.(s.id);
  };
  const agent = store.agents.find((a) => a.id === s.agent)?.label ?? s.agent;
  const links = store.linksOf(s.id).length;
  return [
    !page && { label: t("sessionPicker.open"), icon: ExternalLink, action: pick },
    s.resumable && (!page || o.resume) && { label: t("sessionPicker.resume"), icon: Play, action: () => (store.select(s.id), store.resume()) },
    (s.state === "working" || s.state === "waiting-approval") && { label: t("sessionPicker.interrupt"), icon: Square, action: () => (store.select(s.id), store.cancel()) },
    { separator: true },
    page && !isMobile.value && { label: links ? `${t("app.links")} · ${links}` : t("app.links"), icon: Link2, action: () => (linksOpen.value = !linksOpen.value) },
    page && { label: t("sessionHeader.changes"), icon: GitCompareArrows, action: openChanges },
    page && { label: t("app.history"), icon: History, action: () => (store.view = { kind: "audit", scope: { session: s.id } }) },
    page && !!s.raceId && { label: t("app.race"), icon: Swords, action: () => store.showRace(s.raceId!) },
    page && { separator: true },
    s.mounts[0] && { label: t("sessionPicker.copyBranch"), icon: GitBranch, action: () => copyText(s.mounts[0]!.branch, t("sessionPicker.branchCopied")) },
    { label: t("sessionPicker.copyWorktree"), icon: Copy, action: () => copyText(s.cwd, t("sessionPicker.pathCopied")) },
    !!s.continueCommand && { label: t("sessionPicker.continueOutside", { agent }), icon: SquareTerminal, hint: t("sessionPicker.continueOutsideTitle"), action: () => copyText(s.continueCommand!, t("sessionPicker.commandCopied")) },
    { label: t("sessionPicker.rename"), icon: Pencil, action: () => (pick(), (store.renaming = s.id)) },
    { label: t("sessionPicker.copyTitle"), icon: Copy, action: () => copyText(s.title, t("sessionPicker.titleCopied")) },
    { separator: true },
    (store.isAdmin || s.createdBy === store.me?.id) && { label: t("sessionPicker.remove"), icon: Trash2, danger: true, action: () => { if (confirm(t("sessionPicker.confirmRemove", { title: s.title }))) store.removeSession(s.id); } },
  ];
}
