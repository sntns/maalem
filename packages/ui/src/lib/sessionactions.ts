import { History, Link2, Play, SquareTerminal, Swords, type LucideIcon } from "@lucide/vue";
import type { SessionSummary } from "@maalem/protocol";
import { t } from "@/i18n";
import { copyText } from "@/lib/contextmenu";
import { linksOpen } from "@/lib/history";
import type { useMaalem } from "@/stores/maalem";

/**
 * What can be done with a session from its own page, listed in its "⋯" menu on the desktop and on a phone alike
 * (`sessionMenu`, lib/sessionmenu.ts): one list, so that an action added to one is on the other too.
 */
export interface SessionAction {
  key: "race" | "links" | "history" | "continue" | "resume";
  label: string;
  /** Says more than the label, on hover. */
  title?: string;
  icon: LucideIcon;
  /** For a switch: whether it is on. */
  pressed?: boolean;
  /** How many there are, next to the label. */
  count?: number;
  /** The one that should be seen first. */
  strong?: boolean;
  run(): void;
}

type Store = Pick<ReturnType<typeof useMaalem>, "agents" | "linksOf" | "showRace" | "resume"> & { view: unknown };

export function sessionActions(store: Store, s: SessionSummary): SessionAction[] {
  const links = store.linksOf(s.id).length;
  const agent = store.agents.find((a) => a.id === s.agent)?.label ?? s.agent;
  const out: (SessionAction | false)[] = [
    !!s.raceId && { key: "race", label: t("app.race"), title: t("app.raceTitle"), icon: Swords, strong: true, run: () => store.showRace(s.raceId!) },
    { key: "links", label: t("app.links"), title: t("app.linksTitle"), icon: Link2, pressed: linksOpen.value, ...(links ? { count: links } : {}), run: () => void (linksOpen.value = !linksOpen.value) },
    { key: "history", label: t("app.history"), title: t("app.historyTitle"), icon: History, run: () => void (store.view = { kind: "audit", scope: { session: s.id } }) },
    !!s.continueCommand && { key: "continue", label: t("sessionPicker.continueOutside", { agent }), title: t("sessionPicker.continueOutsideTitle"), icon: SquareTerminal, run: () => void copyText(s.continueCommand!, t("sessionPicker.commandCopied")) },
    !!s.resumable && { key: "resume", label: t("app.resume"), icon: Play, strong: true, run: () => store.resume() },
  ];
  return out.filter((a): a is SessionAction => !!a);
}
