<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { useResizeObserver } from "@vueuse/core";
import { computed, nextTick, onMounted, ref, watch, type Component } from "vue";
import { useI18n } from "vue-i18n";
import CiIcon from "./CiIcon.vue";
import Counts from "./Counts.vue";
import { openMenuUnder, type MenuItem } from "@/lib/contextmenu";
import { TAB_TONE, type TabState } from "@/lib/sessionviews";
import { fitTabs } from "@/lib/tabfit";
import { cn } from "@/lib/utils";

/**
 * One row of named tabs across a page (a session's views, the Overview's pages). It never wraps nor scrolls: the last tabs that do
 * not fit are in "More", with the views (`more`) that are only named there. What fits is worked out from the names and the longest state each tab may have
 * (`lib/tabfit.ts`), so nothing moves when a state changes. A view opened from "More" gives it its name.
 */
export interface RowTab {
  key: string; label: string; icon?: Component; state?: TabState; counts?: { adds: number; dels: number }; longest?: string[];
  /** Stays in the row as long as another tab can give way. */
  keep?: boolean;
  /** A line before it: another kind of tab starts here. */
  separated?: boolean;
  /** The person cannot drag it. */
  fixed?: boolean;
}
const props = defineProps<{ tabs: RowTab[]; more?: RowTab[]; active?: string; label: string; movable?: boolean; /** What "More" offers after its views. */ also?: MenuItem[] }>();
const emit = defineEmits<{ pick: [key: string]; menu: [e: MouseEvent, key: string]; move: [key: string, before: string] }>();
const { t } = useI18n();

const row = ref<HTMLElement>(), ruler = ref<HTMLElement>();
const fits = ref<boolean[]>([]);
const shown = computed(() => props.tabs.filter((_, i) => fits.value[i] !== false));
const hidden = computed(() => [...props.tabs.filter((x) => !shown.value.includes(x)), ...(props.more ?? [])]);
const opened = computed(() => hidden.value.find((x) => x.key === props.active));

/** What "More" may be called: its own name, or the one of any view that can be in it. */
const names = computed(() => {
  const at = props.tabs.findIndex((x) => x.separated);
  return [...new Set([t("sessionTabs.more"), ...[...props.tabs.slice(at > 0 ? at : 1), ...(props.more ?? [])].map((x) => x.label)])];
});
function measure() {
  if (!row.value || !ruler.value) return;
  const width = (what: string) => [...ruler.value!.querySelectorAll(`[data-${what}]`)].map((el) => el.getBoundingClientRect().width);
  const style = getComputedStyle(row.value);
  const at = props.tabs.findIndex((x) => x.separated);
  fits.value = fitTabs({
    widths: width("tab"),
    keep: props.tabs.map((x) => !!x.keep),
    ...(at >= 0 ? { separatorBefore: at } : {}),
    separator: 1,
    gap: Number.parseFloat(style.columnGap) || 0,
    more: Math.max(...width("more")),
    always: !!(props.more?.length || props.also?.length),
    room: row.value.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight),
  });
}
onMounted(measure);
useResizeObserver(row, measure);
useResizeObserver(ruler, measure); // the font, the zoom or the language changed
watch(() => [props.tabs, props.more].map((l) => l?.map((x) => `${x.key}${x.keep}${x.label}${x.state?.mark ? x.state.text : ""}`).join()).join("|"), () => nextTick(measure));

const others = (e: MouseEvent) => openMenuUnder(e, hidden.value.map((x) => ({ label: x.label, ...(x.icon ? { icon: x.icon } : {}), ...(x.state ? { hint: x.state.title ?? x.state.text, waits: x.state.tone === "wait" } : {}), ...(x.key === props.active ? { current: true } : {}), action: () => emit("pick", x.key) } as MenuItem)).concat(props.also?.length ? [{ separator: true }, ...props.also] : []), true);

const dragging = ref(""), over = ref("");
function drop(before: string) {
  if (dragging.value && dragging.value !== before) emit("move", dragging.value, before);
  dragging.value = over.value = "";
}
const TAB = "flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[0.84375rem] outline-none focus-visible:underline";
const STATE = "text-xs font-semibold tabular-nums";
const look = (on: boolean) => cn(TAB, on ? "font-semibold text-foreground shadow-[inset_0_-2px_var(--foreground)]" : "text-foreground/75 hover:text-foreground");
</script>

<template>
  <div ref="row" class="relative flex h-10 shrink-0 items-stretch gap-5 overflow-hidden border-b px-5">
    <div role="tablist" :aria-label="label" class="contents">
      <template v-for="x in shown" :key="x.key">
        <span v-if="x.separated" class="my-[0.7rem] w-px shrink-0 bg-border" aria-hidden="true" />
        <button
          type="button"
          role="tab"
          :data-view="x.key"
          :aria-selected="x.key === active"
          :draggable="movable && !x.fixed"
          :class="cn(look(x.key === active), over === x.key && 'bg-accent')"
          @click="emit('pick', x.key)"
          @contextmenu="emit('menu', $event, x.key)"
          @dragstart="dragging = x.key"
          @dragover="movable && !x.fixed && ($event.preventDefault(), (over = x.key))"
          @dragleave="over = ''"
          @drop.prevent="drop(x.key)"
          @dragend="dragging = over = ''"
        >
          <!-- the bold name keeps its room: the tabs do not move when one is chosen -->
          <span class="grid"><span class="col-start-1 row-start-1">{{ x.label }}</span><span class="invisible col-start-1 row-start-1 font-semibold" aria-hidden="true">{{ x.label }}</span></span>
          <span v-if="x.state" :class="cn(STATE, 'flex items-center gap-1', TAB_TONE[x.state.tone])" :title="x.state.title">{{ x.state.text }}<CiIcon v-if="x.state.mark" :state="x.state.mark" class="size-3.5" /></span>
          <Counts v-else-if="x.counts" class="text-xs font-medium" :adds="x.counts.adds" :dels="x.counts.dels" />
        </button>
      </template>
    </div>
    <button v-if="hidden.length || also?.length" type="button" data-more :class="cn(look(!!opened), !opened && 'text-muted-foreground')" aria-haspopup="menu" :title="opened ? t('sessionTabs.moreTitle') : undefined" @click="others">{{ opened?.label ?? t("sessionTabs.more") }}<ChevronDown class="size-3.5" /></button>
    <!-- every name at its widest, never seen: what the row's room is measured with -->
    <div ref="ruler" class="pointer-events-none invisible absolute left-0 top-0 flex h-0" aria-hidden="true">
      <span v-for="x in tabs" :key="x.key" data-tab :class="cn(TAB, 'font-semibold')">{{ x.label }}<span v-if="x.state?.mark" class="size-3.5" /><span v-if="x.state?.mark && x.state.text" :class="STATE">{{ x.state.text }}</span><span v-if="x.longest" :class="cn(STATE, 'grid')"><span v-for="l in x.longest" :key="l" class="col-start-1 row-start-1">{{ l }}</span></span></span>
      <span v-for="x in names" :key="`more ${x}`" data-more :class="cn(TAB, 'font-semibold')">{{ x }}<span class="size-3.5" /></span>
    </div>
  </div>
</template>
