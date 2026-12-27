<script setup lang="ts">
import { ChevronRight, ListTree, Files } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import FileIcon from "@/components/FileIcon.vue";
import { buildTree, dirsWithChanges, flatten } from "@/lib/filetree";
import { type DiffFile, STATUS_LETTER, statusColour } from "@/lib/diff";
import { cn } from "@/lib/utils";
import { tagsAround } from "@/lib/turns";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/** The review's left column: what the session changed, in its folders; or the whole worktree with the changes coloured. */
const props = defineProps<{
  files: DiffFile[];
  /** Turn-by-turn review: for each file, the turns (numbers) that wrote it; `turn` is the one shown, `capped` when lists are partial. */
  touchedBy?: Map<string, number[]>;
  turn?: number;
  capped?: boolean;
}>();
const emit = defineEmits<{ goto: [path: string]; turn: [n: number] }>();
const { t } = useI18n();
const store = useMaalem();
const editor = useEditor();

const mode = computed<"changed" | "all">(() => (store.setting<string>("review.tree") === "all" ? "all" : "changed"));
const setMode = (m: "changed" | "all") => store.setSetting("user", "review.tree", m);

const byPath = computed(() => new Map(props.files.map((f) => [f.path, f])));
const changedPaths = computed(() => props.files.map((f) => f.path));
const allPaths = computed(() => {
  const all = new Set(store.files[store.selectedId ?? ""] ?? []);
  for (const p of changedPaths.value) all.add(p); // a deleted file is no longer in the worktree
  return [...all];
});
const tree = computed(() => buildTree(mode.value === "all" ? allPaths.value : changedPaths.value, Object.fromEntries(changedPaths.value.map((p) => [p, byPath.value.get(p)?.status === "added" ? "A" : "M"]))));

// "all" needs the worktree listing; keep it current while the diff moves
const signature = computed(() => changedPaths.value.join("|"));
watch([mode, () => store.selectedId, signature], () => mode.value === "all" && store.loadFiles(), { immediate: true });

// open folders: everything with changes at first sight (per session and mode), then what the reader toggles
const opened = ref(new Set<string>());
const known = new Set<string>();
let ctx = "";
watch(
  [tree, () => store.selectedId, mode],
  () => {
    const now = `${store.selectedId}|${mode.value}`;
    if (now !== ctx) {
      ctx = now;
      known.clear();
      opened.value = new Set();
    }
    const next = new Set(opened.value);
    for (const d of dirsWithChanges(tree.value)) if (!known.has(d)) (known.add(d), next.add(d));
    opened.value = next;
  },
  { immediate: true },
);
const rows = computed(() => flatten(tree.value, opened.value));
function toggle(path: string) {
  const s = new Set(opened.value);
  if (s.has(path)) s.delete(path);
  else s.add(path);
  opened.value = s;
}
function click(r: (typeof rows.value)[number]) {
  if (r.node.dir) return toggle(r.node.path);
  if (byPath.value.has(r.node.path)) emit("goto", r.node.path);
  else if (store.selectedId) editor.openSessionFile(store.selectedId, r.node.path);
}
const tags = (path: string) => tagsAround(props.touchedBy?.get(path) ?? [], props.turn);
const statusOf = (path: string) => byPath.value.get(path)?.status;
const colour = (path: string) => statusColour(statusOf(path));
const letter = (path: string) => STATUS_LETTER[statusOf(path) ?? "modified"];
</script>

<template>
  <div class="flex h-full min-h-0 flex-col text-[0.8125rem]">
    <div class="flex shrink-0 items-center gap-1 border-b px-2 py-1.5 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
      <span class="mr-auto" :title="capped ? t('reviewTree.capped') : undefined">{{ mode === "all" ? t("reviewTree.all") : turn ? t("reviewTree.turnFiles", { n: turn }) : t("reviewTree.changed") }}</span>
      <button type="button" :class="cn('rounded p-1 hover:bg-accent', mode === 'changed' && 'bg-accent text-foreground')" :title="t('reviewTree.changedOnly')" @click="setMode('changed')"><ListTree class="size-3.5" /></button>
      <button type="button" :class="cn('rounded p-1 hover:bg-accent', mode === 'all' && 'bg-accent text-foreground')" :title="t('reviewTree.allColoured')" @click="setMode('all')"><Files class="size-3.5" /></button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto py-1" role="tree">
      <!-- a row is the tree item; its turn tags are buttons beside it, never inside it -->
      <div v-for="r in rows" :key="r.node.path" role="treeitem" :aria-expanded="r.node.dir ? r.open : undefined" class="relative flex h-[1.375rem] w-full items-center pr-2 hover:bg-accent/40">
        <button
          type="button"
          :title="r.node.path"
          class="flex h-full min-w-0 flex-1 items-center gap-1 text-left"
          :style="{ paddingLeft: `${r.depth * 12 + 8}px` }"
          @click="click(r)"
        >
          <span v-for="d in r.depth" :key="d" class="pointer-events-none absolute inset-y-0 w-px bg-border/60" :style="{ left: `${(d - 1) * 12 + 14}px` }" />
          <ChevronRight v-if="r.node.dir" :class="cn('size-3.5 shrink-0 transition-transform', r.open && 'rotate-90')" />
          <span v-else class="size-3.5 shrink-0" />
          <FileIcon v-if="!r.node.dir" :name="r.node.name" />
          <span :class="cn('truncate', r.node.dir ? (r.node.changes ? 'text-amber-300' : '') : colour(r.node.path))">{{ r.node.name }}</span>
          <template v-if="!r.node.dir && byPath.get(r.node.path)">
            <span class="ml-auto shrink-0 font-mono text-[0.625rem] text-emerald-400">+{{ byPath.get(r.node.path)!.adds }}</span>
            <span class="shrink-0 font-mono text-[0.625rem] text-red-400">−{{ byPath.get(r.node.path)!.dels }}</span>
            <span :class="cn('w-3 shrink-0 text-center text-[0.6875rem] font-medium', colour(r.node.path))">{{ letter(r.node.path) }}</span>
          </template>
          <span v-else-if="r.node.dir && r.node.changes" class="ml-auto size-1.5 shrink-0 rounded-full bg-amber-300" />
        </button>
        <!-- the turns that wrote it; a click goes to that turn -->
        <span v-if="!r.node.dir && tags(r.node.path).shown.length > 1" class="ml-1 flex shrink-0 gap-0.5 font-mono text-[0.625rem]">
          <span v-if="tags(r.node.path).hidden" class="text-muted-foreground" :title="t('reviewTree.moreTurns', { count: tags(r.node.path).hidden })">+{{ tags(r.node.path).hidden }}</span>
          <button
            v-for="n in tags(r.node.path).shown"
            :key="n"
            type="button"
            :class="cn('rounded px-0.5 hover:bg-accent', n === turn ? 'text-foreground' : 'text-amber-300/80')"
            :title="t('reviewTree.goTurn', { n })"
            :aria-label="t('reviewTree.goTurn', { n })"
            @click="emit('turn', n)"
          >T{{ n }}</button>
        </span>
      </div>
      <p v-if="!rows.length" class="px-3 py-2 text-xs text-muted-foreground">{{ t("reviewTree.empty") }}</p>
    </div>
  </div>
</template>
