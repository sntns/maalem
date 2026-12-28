import type { Component } from "vue";
import { shallowRef } from "vue";
import { toast } from "vue-sonner";
import { t } from "@/i18n";

export type MenuItem =
  | {
      label: string; action: () => void; icon?: Component; danger?: boolean; disabled?: boolean; hint?: string;
      /** The hint tells of something that waits on the person. */
      waits?: boolean;
      /** The choice in force. */
      current?: boolean;
      /** A second thing the line can do: a button at its end while the line is pointed at (→ goes to it), and ⌘/Ctrl + click or Enter. */
      aside?: { label: string; action: () => void; icon?: Component };
    }
  | { separator: true };

/** The one menu that is open, if any (see ContextMenu.vue). */
export const menu = shallowRef<{ x: number; y: number; items: MenuItem[]; /** The button it opened under: at least as wide, and a second click on it closes. */ anchor?: HTMLElement; /** Its right edge is under the button's, not its left one (a button at the end of a line). */ end?: boolean; /** What was clicked: the menu closes when it scrolls away. */ from?: Node } | null>(null);

type Items = (MenuItem | false | null | undefined)[];
/** No leading, trailing or doubled separators, whatever the conditions removed. */
function tidy(items: Items): MenuItem[] {
  const list = items.filter((i): i is MenuItem => !!i);
  return list.filter((i, k) => !("separator" in i) || (k > 0 && k < list.length - 1 && !("separator" in list[k - 1]!)));
}
/** Show `items` where the right click happened; replaces the browser's own menu. */
export function openMenu(e: MouseEvent, items: Items) {
  const clean = tidy(items);
  if (!clean.length) return;
  e.preventDefault();
  e.stopPropagation();
  menu.value = { x: e.clientX, y: e.clientY, items: clean, from: (e.currentTarget ?? e.target) as Node };
}
/** The same menu under the button that opens it, aligned with its left edge (`end`: its right one). */
export function openMenuUnder(e: MouseEvent, items: Items, end = false) {
  const anchor = e.currentTarget as HTMLElement;
  if (menu.value?.anchor === anchor) return void closeMenu();
  if (!tidy(items).length) return;
  e.preventDefault();
  e.stopPropagation();
  openMenuAt(anchor, items, end);
}
/** The menu of a button nobody clicked (a page that opens on it). */
export function openMenuAt(anchor: HTMLElement, items: Items, end = false) {
  const clean = tidy(items);
  const r = anchor.getBoundingClientRect();
  if (clean.length) menu.value = { x: end ? r.right : r.left, y: r.bottom + 4, items: clean, anchor, from: anchor, ...(end ? { end } : {}) };
}
/** Does a scroll of `scrolled` move what the open menu belongs to? An agent writing scrolls the transcript: the menus elsewhere stay. */
export const movesMenu = (scrolled: Node) => !menu.value?.from || scrolled.contains(menu.value.from);
export const closeMenu = () => (menu.value = null);

export async function copyText(text: string, what?: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(what ?? t("contextMenu.copied"));
  } catch {
    toast.error(t("contextMenu.copyFailed"));
  }
}
