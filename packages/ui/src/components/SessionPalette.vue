<script setup lang="ts">
import { GitCompareArrows, LayoutGrid, Plus, Search, SlidersHorizontal, SquareTerminal } from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from "vue";
import { useI18n } from "vue-i18n";
import { activate, overviewMore, overviewTabs } from "@/lib/activity";
import { ATTENTION_LABEL, TONE_CLASS, fold, paletteSections, sessionTone, type SessionTone } from "@/lib/attention";
import FileIcon from "@/components/FileIcon.vue";
import { askNewSession } from "@/lib/newsession";
import { outsideSessions } from "@/lib/history";
import { paletteAsked, paletteKey, previousSession, rankFiles } from "@/lib/palette";
import { moreViews, openTurn, openView, rowViews } from "@/lib/sessionviews";
import { inDesktopApp, isMac, modKey } from "@/lib/titlebar";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * The palette (⌘K anywhere): the workspace's sessions, what waits on the person first, and a few actions; ⌘P lists the files
 * of the open session. ⌃Tab (desktop app only: a browser keeps it) goes back to the session left last.
 */
const store = useMaalem();
const editor = useEditor();
const { t } = useI18n();

const mode = ref<"" | "sessions" | "files">("");
const query = ref("");
const cursor = ref(0);
const input = ref<HTMLInputElement>();

// the session left last; checked again when used (it may have been closed or removed since)
const previous = ref<string>();
watch(() => store.selectedId, (_, old) => old && (previous.value = old));

interface Row { key: string; section: string; label: string; depth?: number; hint?: string; tone?: SessionTone; icon?: Component; file?: boolean; shortcut?: string; keep?: boolean; run: () => void }

const toSession = () => store.view.kind !== "session" && (store.view = { kind: "session" });
const rows = computed<Row[]>(() => {
  const id = store.selectedId;
  if (mode.value === "files") {
    if (!id) return [];
    return rankFiles(store.files[id] ?? [], query.value).map((path) => {
      return { key: `f:${path}`, section: "files", label: path, file: true, run: () => (toSession(), editor.openSessionFile(id, path)) };
    });
  }
  const items = store.attention;
  const sessions = paletteSections(store.wsSessions.filter((s) => !s.reviewOf), items, query.value).flatMap((sec) =>
    sec.sessions.map((s, i): Row => {
      const item = items.find((a) => a.sessionId === s.id);
      const hint = s.id === id ? t("palette.current") : item ? ATTENTION_LABEL[item.kind] : t(`stateBadge.${s.state}`);
      return { key: s.id, section: sec.key, label: s.title, depth: sec.depths[i] ?? 0, tone: sessionTone(s, item), hint, run: () => store.select(s.id) };
    }),
  );
  const q = fold(query.value.trim());
  const actions: Row[] = [
    { key: "a:new", section: "actions", label: t("sessionPicker.newSession"), icon: Plus, shortcut: inDesktopApp ? `${modKey}N` : undefined, run: askNewSession },
    ...(id
      ? [
          { key: "a:review", section: "actions", label: store.unseenTurns.length && !store.selected?.reviewOf ? t("sessionHeader.unread", { count: store.unseenTurns.length }) : t("palette.openReview"), icon: GitCompareArrows, run: () => (toSession(), openTurn()) },
          { key: "a:files", section: "actions", label: t("palette.searchFile"), icon: Search, shortcut: `${modKey}P`, keep: true, run: () => show("files") },
        ]
      : []),
  ];
  // the pages of the workspace, and the views of the open session: found by typing their name, not listed before
  if (q) {
    actions.push(
      ...[...overviewTabs.value, ...overviewMore.value].map((x, n): Row => ({ key: `p:${x.key}`, section: "actions", label: x.key === "overview" ? t("overview.title") : x.label, hint: x.key === "overview" ? "" : t("overview.title"), icon: LayoutGrid, ...(n < Math.min(9, overviewTabs.value.length) ? { shortcut: `${modKey}${n + 1}` } : {}), run: () => activate(x.key) })),
      { key: "p:workspace", section: "actions", label: t("activityBar.workspaceSettings"), icon: SlidersHorizontal, run: () => store.showWorkspace() },
      ...(id ? [...rowViews.value, ...moreViews.value].filter((v) => v.panel !== "review").map((v): Row => ({ key: `v:${v.key}`, section: "actions", label: v.label, hint: t("palette.current"), icon: v.icon, run: () => (toSession(), openView(v)) })) : []),
    );
  }
  // closed sessions are no longer in the left column: here they can be opened again (resumed, renamed, removed from their page)
  const closed: Row[] = store.wsSessions
    .filter((s) => s.state === "closed" && !s.reviewOf && fold(s.title).includes(q))
    .map((s) => ({ key: s.id, section: "closed", label: s.title, tone: "idle", hint: t("stateBadge.closed"), run: () => store.select(s.id) }));
  // what an agent did outside Maalem in the workspace's folders, and what was brought in and not gone on with yet (admins): followed, not moved
  const agentLabel = (agent: string) => store.agents.find((a) => a.id === agent)?.label ?? agent;
  const outside: Row[] = store.isAdmin
    ? [...outsideSessions(store.recentExternal, store.wsRepos, Infinity), ...store.wsKept]
        .filter((s) => fold(s.title).includes(q))
        .slice(0, 12)
        .map((s) => ({ key: `x:${s.agent}:${s.id}`, section: "outside", label: s.title, icon: SquareTerminal, hint: agentLabel(s.agent), run: () => store.showExternal(s.agent, s.id) }))
    : [];
  return [...sessions, ...closed, ...outside, ...actions.filter((a) => fold(a.label).includes(q))];
});
/** The rows cut into their sections, each row with its index in `rows` (the cursor). */
const groups = computed(() => {
  const out: { section: string; rows: { row: Row; n: number }[] }[] = [];
  rows.value.forEach((row, n) => {
    if (out.at(-1)?.section !== row.section) out.push({ section: row.section, rows: [] });
    out.at(-1)!.rows.push({ row, n });
  });
  return out;
});
const loading = computed(() => mode.value === "files" && !!store.selectedId && !store.files[store.selectedId]);
const SECTION: Record<string, () => string> = {
  attention: () => t("palette.attention"),
  running: () => t("palette.running"),
  others: () => t("palette.others"),
  outside: () => t("palette.outside"),
  closed: () => t("palette.closed"),
  actions: () => t("palette.actions"),
  files: () => t("palette.files"),
};

// where the focus was before the palette: it goes back there when the palette closes
let opener: HTMLElement | null = null;
function show(m: "sessions" | "files") {
  if (!mode.value) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  mode.value = m;
  query.value = "";
  cursor.value = 0;
  if (m === "files") store.loadFiles();
  else store.loadRecent();
  void nextTick(() => input.value?.focus());
}
function close() {
  mode.value = "";
  const back = opener;
  opener = null;
  void nextTick(() => back?.isConnected && back.focus());
}
function run(row: Row | undefined) {
  if (!row) return;
  if (!row.keep) close();
  row.run();
}
watch(query, () => (cursor.value = 0));
watch(paletteAsked, (m) => {
  if (!m) return;
  paletteAsked.value = "";
  show(m);
});
// the list can shrink while open (files arrive, a session closes): the cursor stays on a row
watch(() => rows.value.length, (n) => cursor.value >= n && (cursor.value = Math.max(0, n - 1)));
watch(cursor, (n) => void nextTick(() => document.getElementById(`palette-row-${n}`)?.scrollIntoView({ block: "nearest" })));

function onField(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return; // Enter or an arrow that belongs to an input method's candidate window
  const n = rows.value.length;
  if (e.key === "Tab") e.preventDefault(); // the field is the only thing to focus in the palette
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (n) cursor.value = (cursor.value + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
  } else if (e.key === "Enter") {
    e.preventDefault();
    run(rows.value[cursor.value]);
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    close();
  } else if (e.key === "Backspace" && !query.value && mode.value === "files") show("sessions");
}

function onKey(e: KeyboardEvent) {
  const what = paletteKey(e, { isMac, desktop: inDesktopApp });
  if (what === "palette") {
    e.preventDefault();
    if (mode.value) close();
    else show("sessions");
  } else if (what === "files" && store.selectedId) {
    e.preventDefault(); // the browser would print the page
    show("files");
  } else if (what === "previous") {
    const id = previousSession(previous.value, store.selectedId ?? undefined, store.wsSessions);
    if (!id) return;
    e.preventDefault();
    close();
    store.select(id);
  }
}
onMounted(() => addEventListener("keydown", onKey));
onBeforeUnmount(() => removeEventListener("keydown", onKey));
</script>

<template>
  <template v-if="mode">
    <div class="fixed inset-0 z-40 bg-black/40" @click="close" />
    <div role="dialog" aria-modal="true" :aria-label="t('palette.label')" @mousedown="(e: MouseEvent) => e.target !== input && e.preventDefault()" class="fixed left-1/2 top-[12vh] z-50 flex max-h-[70vh] w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-2xl">
      <div class="flex shrink-0 items-center gap-2 border-b px-3">
        <Search class="size-4 shrink-0 text-muted-foreground" />
        <input
          ref="input"
          v-model="query"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls="palette-list"
          :aria-activedescendant="rows.length ? `palette-row-${cursor}` : undefined"
          :placeholder="mode === 'files' ? t('palette.filePlaceholder') : t('palette.placeholder')"
          class="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          @keydown="onField"
        />
        <kbd class="shrink-0 rounded border px-1.5 text-[0.6875rem] text-muted-foreground">{{ t("palette.escape") }}</kbd>
      </div>
      <ul id="palette-list" role="listbox" :aria-label="t('palette.label')" class="min-h-0 flex-1 overflow-y-auto py-1">
        <li v-for="g in groups" :key="g.section" role="group" :aria-labelledby="`palette-section-${g.section}`">
          <div :id="`palette-section-${g.section}`" class="px-3 pb-1 pt-2 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">{{ SECTION[g.section]!() }}</div>
          <ul role="presentation">
            <li
              v-for="{ row: r, n } in g.rows"
              :id="`palette-row-${n}`"
              :key="r.key"
              role="option"
              :aria-selected="n === cursor"
              :class="cn('relative mx-1 flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm', n === cursor && 'bg-accent')"
              :style="r.depth ? { paddingLeft: `${0.5 + Math.min(r.depth, 4) * 1}rem` } : undefined"
              @mousemove="(e: MouseEvent) => (e.movementX || e.movementY) && (cursor = n)"
              @click="run(r)"
            >
              <span v-if="r.tone" :class="cn('size-2 shrink-0 rounded-full', TONE_CLASS[r.tone].dot)" />
              <FileIcon v-else-if="r.file" :name="r.label" />
              <component :is="r.icon" v-else-if="r.icon" class="size-4 shrink-0 text-muted-foreground" />
              <span :class="cn('min-w-0 flex-1 truncate', r.section === 'files' && 'font-mono text-[0.8125rem]')"><span v-if="r.depth" class="sr-only">{{ t("palette.subSession") }} </span>{{ r.label }}</span>
              <span v-if="r.hint" class="shrink-0 text-xs text-muted-foreground">{{ r.hint }}</span>
              <kbd v-if="r.shortcut" class="shrink-0 rounded border px-1.5 text-[0.6875rem] text-muted-foreground">{{ r.shortcut }}</kbd>
            </li>
          </ul>
        </li>
        <li v-if="!rows.length" role="presentation" class="px-3 py-3 text-sm text-muted-foreground">{{ loading ? t("palette.loading") : t("palette.none") }}</li>
      </ul>
      <p v-if="inDesktopApp && mode === 'sessions'" class="shrink-0 border-t px-3 py-1.5 text-xs text-muted-foreground">{{ t("palette.previous") }}</p>
    </div>
  </template>
</template>
