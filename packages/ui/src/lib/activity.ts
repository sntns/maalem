import { computed, ref, watch } from "vue";
import { activityItems } from "@/extensions/host";
import { t } from "@/i18n";
import { panelFits, panelShown, sidebarOpen } from "@/lib/layout";
import { isMobile } from "@/lib/mobile";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** What the side panel shows. The core ones are fixed; an extension's is `ext:<extension>:<id>`. */
export type CorePanel = "sessions" | "explorer" | "tasks" | "messages";
// "explorer" is the open session's files, opened from the session's header (a phone: its Files chip); "sessions" is the page of a phone.
// The bar itself only goes places: the Workspace page, tasks, messages, extensions' panels.
const storedPanel = localStorage.getItem("maalem.activity.panel") || "explorer";
// a phone lands on its list of sessions (its Files are a chip of the session), a desktop never on that phone page
export const activePanel = ref<string>(isMobile.value ? (storedPanel === "explorer" ? "sessions" : storedPanel) : storedPanel === "sessions" ? "explorer" : storedPanel);
watch(activePanel, (v) => localStorage.setItem("maalem.activity.panel", v));

const read = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "") as T;
  } catch {
    return fallback;
  }
};
/** The reader's own order and hidden icons, remembered. Ids not listed keep their natural place after the listed ones. */
export const activityOrder = ref<string[]>(read("maalem.activity.order", []));
export const activityHidden = ref<string[]>(read("maalem.activity.hidden", []));
watch(activityOrder, (v) => localStorage.setItem("maalem.activity.order", JSON.stringify(v)), { deep: true });
watch(activityHidden, (v) => localStorage.setItem("maalem.activity.hidden", JSON.stringify(v)), { deep: true });

/** `label` is read when needed so that it follows the language. */
export const CORE_ITEMS: { key: CorePanel; readonly label: string }[] = [
  { key: "sessions", get label() { return t("activity.sessions"); } },
  { key: "explorer", get label() { return t("activity.explorer"); } },
  { key: "tasks", get label() { return t("activity.tasks"); } },
  { key: "messages", get label() { return t("activity.messages"); } },
];

/** Every icon of the top group, in the order the reader chose (core ones first by default, then the extensions'). */
export const allItems = computed(() => {
  const natural = [...CORE_ITEMS.filter((c) => c.key !== "sessions" && c.key !== "explorer").map((c) => ({ key: c.key as string, label: c.label, ext: false })), ...activityItems.value.map((i) => ({ key: i.key, label: i.label, ext: true }))];
  const rank = (k: string) => {
    const at = activityOrder.value.indexOf(k);
    return at === -1 ? 1000 + natural.findIndex((n) => n.key === k) : at;
  };
  return [...natural].sort((a, b) => rank(a.key) - rank(b.key));
});
export const visibleItems = computed(() => allItems.value.filter((i) => !activityHidden.value.includes(i.key)));
export const hiddenItems = computed(() => allItems.value.filter((i) => activityHidden.value.includes(i.key)));

export function hideItem(key: string) {
  if (visibleItems.value.length <= 1) return; // keep at least one
  activityHidden.value = [...activityHidden.value, key];
}
export const showItem = (key: string) => (activityHidden.value = activityHidden.value.filter((k) => k !== key));
/** Move `key` to the place of `before` (or the end). */
export function moveItem(key: string, before?: string) {
  const keys = allItems.value.map((i) => i.key).filter((k) => k !== key);
  const at = before ? keys.indexOf(before) : -1;
  keys.splice(at === -1 ? keys.length : at, 0, key);
  activityOrder.value = keys;
}

/** Whether the side panel is on screen; every reader asks this rather than `sidebarOpen`, which a maximized pane leaves as it was. */
// the session's files with no session open would be an empty column
export const sidePanelShown = () => {
  const store = useMaalem();
  return panelShown({ sidebarOpen: sidebarOpen.value, view: store.view.kind, maximized: useEditor().view.maximized }) && !(activePanel.value === "explorer" && !store.selected && !isMobile.value);
};

/** Show the side panel, taking it back from a maximized pane. */
export function showSidePanel() {
  sidebarOpen.value = true;
  useEditor().setMaximized(false);
}

/** Click (or shortcut) on an icon of the top group. Showing the same panel again folds the side panel, as in VS Code. */
export function activate(key: string) {
  const store = useMaalem();
  const item = activityItems.value.find((i) => i.key === key);
  if (item && !item.panel) {
    if (item.view) store.view = { kind: "ext", key };
    return;
  }
  const away = !panelFits(store.view.kind);
  if (away) store.view = { kind: "session" };
  if (activePanel.value === key && sidePanelShown() && !away) {
    sidebarOpen.value = false;
    return;
  }
  activePanel.value = key;
  showSidePanel();
  if (item?.view && !item.panel) store.view = { kind: "ext", key };
}
export const isActive = (key: string) => {
  const store = useMaalem();
  const item = activityItems.value.find((i) => i.key === key);
  if (item && !item.panel) return store.view.kind === "ext" && store.view.key === key;
  return activePanel.value === key && sidePanelShown();
};
