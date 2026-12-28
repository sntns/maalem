import { CircleDot, Copy, CornerLeftUp, ExternalLink, GitBranch, GitCompareArrows, Pencil, Play, ShieldCheck, Square, SquareTerminal, Trash2 } from "@lucide/vue";
import type { SessionSummary } from "@maalem/protocol";
import { t } from "@/i18n";
import { stateSaid } from "@/lib/attention";
import { copyText, type MenuItem } from "@/lib/contextmenu";
import { isMobile } from "@/lib/mobile";
import { sessionActions } from "@/lib/sessionactions";
import { parentOf } from "@/lib/sessiontree";
import { openChanges } from "@/lib/sessionviews";
import { useMaalem } from "@/stores/maalem";

/**
 * What one can do with a session: one list for its line in the session list (`list`, which opens it first) and for the "⋯" of its
 * page (`page`: it first tells what the header leaves out, the state, who started it and what the agent can reach; the header shows Resume already, unless `resume` asks for it, as a phone's page does; a phone's page has no links strip).
 */
export function sessionMenu(s: SessionSummary, o: { where: "list" | "page"; resume?: boolean; picked?: (id: string) => void }): (MenuItem | false | undefined)[] {
  const store = useMaalem();
  const page = o.where === "page";
  const pick = () => {
    store.select(s.id);
    o.picked?.(s.id);
  };
  const agent = store.agents.find((a) => a.id === s.agent)?.label ?? s.agent;
  const parent = page ? parentOf(s, store.sessions) : undefined;
  const reach = page && s.id === store.selectedId && store.meta.confinement?.mode === "files" ? store.meta.confinement : undefined;
  const tells = { disabled: true, action: () => {} };
  return [
    page && !isMobile.value && { label: stateSaid(s), icon: CircleDot, ...(s.createdBy && s.createdBy !== store.me?.id ? { hint: t("app.by", { name: store.userName(s.createdBy) }) } : {}), ...tells },
    // a phone's page has a shield of its own for it
    !!reach && !isMobile.value && { label: t("app.confinedTitle", { writable: reach.writable?.join(", ") ?? "", denyRead: reach.denyRead?.join(", ") ?? "" }), icon: ShieldCheck, ...tells },
    !!s.parentId && page && { label: t("sessionHeader.subSessionOf", { title: parent?.title ?? store.sessionLabel(s.parentId) }), icon: CornerLeftUp, disabled: !parent, action: () => parent && store.select(parent.id) },
    { separator: true },
    !page && { label: t("sessionPicker.open"), icon: ExternalLink, action: pick },
    s.resumable && (!page || o.resume) && { label: t("sessionPicker.resume"), icon: Play, action: () => (store.select(s.id), store.resume()) },
    (s.state === "working" || s.state === "waiting-approval" || !!s.ownTurn) && { label: t("sessionPicker.interrupt"), icon: Square, action: () => (store.select(s.id), store.cancel()) },
    { separator: true },
    page && { label: t("sessionHeader.changes"), icon: GitCompareArrows, action: openChanges },
    // what the page offers (lib/sessionactions.ts): Resume and "continue outside" have their own places here; a phone's page has no links strip
    ...(page ? sessionActions(store, s).filter((a) => a.key !== "resume" && a.key !== "continue" && !(a.key === "links" && isMobile.value)) : []).map((a) => ({
      label: a.count ? `${a.label} · ${a.count}` : a.label, icon: a.icon, ...(a.title ? { hint: a.title } : {}), action: a.run,
    })),
    page && { separator: true },
    s.mounts[0] && { label: t("sessionPicker.copyBranch"), icon: GitBranch, hint: s.mounts[0].branch, action: () => copyText(s.mounts[0]!.branch, t("sessionPicker.branchCopied")) },
    { label: t("sessionPicker.copyWorktree"), icon: Copy, action: () => copyText(s.cwd, t("sessionPicker.pathCopied")) },
    !!s.continueCommand && { label: t("sessionPicker.continueOutside", { agent }), icon: SquareTerminal, hint: t("sessionPicker.continueOutsideTitle"), action: () => copyText(s.continueCommand!, t("sessionPicker.commandCopied")) },
    { label: t("sessionPicker.rename"), icon: Pencil, action: () => (pick(), (store.renaming = s.id)) },
    { label: t("sessionPicker.copyTitle"), icon: Copy, action: () => copyText(s.title, t("sessionPicker.titleCopied")) },
    { separator: true },
    (store.isAdmin || s.createdBy === store.me?.id) && { label: t("sessionPicker.remove"), icon: Trash2, danger: true, action: () => { if (confirm(t("sessionPicker.confirmRemove", { title: s.title }))) store.removeSession(s.id); } },
  ];
}
