import { AppWindow } from "@lucide/vue";
import { toast } from "vue-sonner";
import { t } from "@/i18n";
import { menu, type MenuItem } from "@/lib/contextmenu";
import { lookForWindows, otherWindows, windowKey } from "@/lib/windows";

/** What the app's File menu sends to the window in front (packages/desktop/src/main.ts); `preventDefault` tells it that this page copes. */
export const NEW_WINDOW_EVENT = "maalem-new-window";

export interface WindowChoice { id: string; name: string; daemon?: string; /** Said beside it: the daemon, when there are several. */ on?: string }
interface Source {
  workspaces: { id: string; name: string }[];
  workspace?: { id: string };
  currentDaemon?: string;
  relay?: { daemons: { id: string; name: string; online: boolean; workspaces: { id: string; name: string }[] }[] } | null;
}

/** The workspaces that can have a window beside this one: never the one it shows, which would only be the same window twice. */
export function windowChoices(s: Source): WindowChoice[] {
  const away = s.currentDaemon ? (s.relay?.daemons ?? []).filter((d) => d.online && d.id !== s.currentDaemon) : [];
  return [
    ...s.workspaces.filter((w) => w.id !== s.workspace?.id).map((w) => ({ id: w.id, name: w.name, ...(s.currentDaemon ? { daemon: s.currentDaemon } : {}) })),
    ...away.flatMap((d) => d.workspaces.map((w) => ({ id: w.id, name: w.name, daemon: d.id, on: d.name }))),
  ];
}

/** "New window": asks which other workspace to open beside this one; nothing opens before the answer. */
export async function askNewWindow(source: Source, open: (id: string, daemon?: string) => void): Promise<void> {
  const choices = windowChoices(source);
  if (!choices.length) return void toast.info(t("workspaceSelect.noOther"));
  await lookForWindows();
  const items: MenuItem[] = [
    { label: t("workspaceSelect.openInWindow"), icon: AppWindow, disabled: true, action: () => {} },
    ...choices.map((c) => ({
      label: c.name,
      hint: [otherWindows.value.has(windowKey(c.id, c.daemon)) && t("workspaceSelect.hasWindow"), c.on].filter(Boolean).join(" · "),
      action: () => open(c.id, c.daemon),
    })),
  ];
  // under the workspace's name, or at the top of the page when the column is hidden
  const title = document.querySelector<HTMLElement>('.window-nav-title button[aria-haspopup="menu"]');
  const r = title?.getBoundingClientRect();
  menu.value = { x: r?.left ?? 24, y: r ? r.bottom + 4 : 56, items, ...(title ? { anchor: title, from: title } : {}) };
}
