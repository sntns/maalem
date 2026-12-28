<script setup lang="ts">
import { ChevronRight } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import Counts from "./Counts.vue";
import type { DiffFile } from "@/lib/diff";
import { fileName, foldGroups, type FileGroup } from "@/lib/reviewgroups";
import { cn } from "@/lib/utils";

/** The files of the diff under this list, by folder (lib/reviewgroups.ts); a click goes to the file's diff. Redrawn folded for another diff (its `key`). */
const props = defineProps<{ groups: FileGroup[]; current?: string }>();
const emit = defineEmits<{ goto: [path: string] }>();
const { t } = useI18n();
const opened = ref(new Set<string>());
const all = ref(false);
const view = computed(() => foldGroups(props.groups, opened.value, all.value));
function toggle(dir: string) {
  const s = new Set(opened.value);
  if (!s.delete(dir)) s.add(dir);
  opened.value = s;
}
const nameOf = (g: FileGroup) => g.label || t("reviewTree.root");
const count = (n: number) => t("turnStrip.files", { count: n }, n);
const restNames = computed(() => view.value.rest.map(nameOf).join(", "));
const row = "flex w-full items-center gap-2 px-4 text-left hover:bg-accent/50";
const TAG: Partial<Record<DiffFile["status"], string>> = { added: "text-emerald-400", deleted: "text-red-400", renamed: "text-muted-foreground" };
</script>

<template>
  <div class="border-b pb-2 pt-1 text-[0.8125rem]" role="group" :aria-label="t('reviewTree.changed')">
    <section v-for="g in view.shown" :key="g.group.dir" class="pb-1">
      <button type="button" :class="cn(row, 'py-1 text-xs text-muted-foreground')" :title="g.group.dir" :aria-expanded="!g.more" @click="toggle(g.group.dir)">
        <span class="min-w-0 truncate">{{ nameOf(g.group) }}</span>
        <span class="ml-auto flex shrink-0 items-center gap-1 tabular-nums">{{ count(g.group.files.length) }}<ChevronRight v-if="!g.files.length" class="size-3" /></span>
      </button>
      <button v-for="f in g.files" :key="f.path" type="button" :class="cn(row, 'py-1 pl-7', f.path === current && 'bg-accent hover:bg-accent')" :aria-current="f.path === current ? 'true' : undefined" :title="f.path" @click="emit('goto', f.path)">
        <span class="min-w-0 truncate" :class="f.status === 'deleted' && 'line-through'">{{ fileName(f.path) }}</span>
        <span v-if="f.status !== 'modified'" :class="cn('shrink-0 text-xs', TAG[f.status])">{{ t(`diffView.status.${f.status}`) }}</span>
        <Counts class="ml-auto text-xs" :adds="f.adds" :dels="f.dels" />
      </button>
      <button v-if="g.files.length && g.more" type="button" :class="cn(row, 'py-1 pl-7 text-muted-foreground')" @click="toggle(g.group.dir)">
        {{ g.tests ? t("reviewTree.moreFilesTests", { count: g.more, tests: g.tests }, g.more) : t("reviewTree.moreFiles", { count: g.more }, g.more) }}
      </button>
    </section>
    <button v-if="view.rest.length" type="button" :class="cn(row, 'py-1 text-xs text-muted-foreground')" :title="restNames" aria-expanded="false" @click="all = true">
      <span class="min-w-0 truncate">{{ restNames }}</span>
      <span class="ml-auto flex shrink-0 items-center gap-1 tabular-nums">{{ count(view.rest.reduce((n, g) => n + g.files.length, 0)) }}<ChevronRight class="size-3" /></span>
    </button>
  </div>
</template>
