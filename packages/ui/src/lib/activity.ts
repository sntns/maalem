import { computed, ref, watch } from "vue";
import { activityItems } from "@/extensions/host";
import { t } from "@/i18n";
import { columnShown, navOpen } from "@/lib/layout";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** The list page of a phone. The core ones are fixed; an extension's is `ext:<extension>:<id>`. A desktop has the left column and the Overview instead. */
export type CorePanel = "sessions" | "explorer" | "tasks" | "messages";
// a phone lands on its list of sessions: "explorer" is the open session's files, reached from its chips
const storedPanel = localStorage.getItem("maalem.activity.panel") || "sessions";
export const activePanel = ref<string>(storedPanel === "explorer" ? "sessions" : storedPanel);
watch(activePanel, (v) => localStorage.setItem("maalem.activity.panel", v));

const read = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "") as T;
  } catch {
    return fallback;
  }
};
/** The reader's own order and hidden tabs of the Overview, remembered. Ids not listed keep their natural place after the listed ones. */
export const activityOrder = ref<string[]>(read("maalem.activity.order", []));
export const activityHidden = ref<string[]>(read("maalem.activity.hidden", []));
watch(activityOrder, (v) => localStorage.setItem("maalem.activity.order", JSON.stringify(v)), { deep: true });
watch(activityHidden, (v) => localStorage.setItem("maalem.activity.hidden", JSON.stringify(v)), { deep: true });

/** The lists of the workspace that are tabs of the Overview on a desktop. `label` is read when needed so that it follows the language. */
export const CORE_ITEMS: { key: "repos" | "ci" | "messages" | "tasks"; readonly label: string }[] = [
  { key: "ci", get label() { return t("activity.ci"); } },
  { key: "repos", get label() { return t("activity.repos"); } },
  { key: "messages", get label() { return t("activity.messages"); } },
  { key: "tasks", get label() { return t("activity.tasks"); } },
];

/** Every tab of the Overview one can move or hide, in the order the reader chose (by default what is to be checked first: the CI and the repositories' code, then the extensions' Git and pull requests). */
export const allItems = computed(() => {
  const [ci, repos, ...core] = CORE_ITEMS.map((c) => ({ key: c.key as string, label: c.label }));
  const natural = [ci!, repos!, ...activityItems.value.map((i) => ({ key: i.key, label: i.label })), ...core];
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

/** The tabs of the Overview: the agents, always first, then the others (Tasks only where there is one, the CI only where a forge tells it). ⌘/Ctrl + 1…9 go through them. */
export const overviewTabs = computed(() => [{ key: "overview", label: t("overview.agents") }, ...visibleItems.value.filter((i) => (i.key !== "tasks" || useMaalem().wsTasks.length > 0) && (i.key !== "ci" || !!useMaalem().ciRepos?.length))]);
/** The others, named in its "More". */
export const overviewMore = computed(() => allItems.value.filter((i) => !overviewTabs.value.some((x) => x.key === i.key)));
/** The pages that are tabs of the Overview. A task's own page is under Tasks. */
export const inOverview = (view: { kind: string }) => ["overview", "repos", "ci", "messages", "tasks", "task", "ext"].includes(view.kind);

/** Whether the left column is on screen; every reader asks this rather than `navOpen`, which a maximized pane leaves as it was. */
export const navShown = () => columnShown({ open: navOpen.value, view: useMaalem().view.kind, maximized: useEditor().view.maximized });

/** Show or hide the left column; one that only gave way to a maximized pane is taken back from it. */
export function toggleNav() {
  const shown = navShown();
  if (!shown) useEditor().setMaximized(false);
  navOpen.value = !shown;
}

/** Click (or shortcut) on a tab of the Overview. */
export function activate(key: string) {
  const store = useMaalem();
  store.view = key === "overview" || key === "repos" || key === "ci" || key === "messages" || key === "tasks" ? { kind: key } : { kind: "ext", key };
}
export const isActive = (key: string) => {
  const view = useMaalem().view;
  if (view.kind === "ext") return view.key === key;
  return view.kind === key || (key === "tasks" && view.kind === "task");
};
