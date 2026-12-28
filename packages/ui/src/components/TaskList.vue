<script setup lang="ts">
import { Check, Copy, ExternalLink, Trash2, Undo2 } from "@lucide/vue";
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { copyText, openMenu } from "@/lib/contextmenu";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** The workspace's tasks: a page on a desktop, a list page on a phone. `adding` shows the field for a new one. */
const adding = defineModel<boolean>("adding", { default: false });
const store = useMaalem();
const { t } = useI18n();
const newTask = ref("");
function addTask() {
  if (!newTask.value.trim()) return;
  store.createTask(newTask.value.trim(), "", []);
  newTask.value = "";
  adding.value = false;
}
function taskMenu(e: MouseEvent, task: (typeof store.wsTasks)[number]) {
  openMenu(e, [
    { label: t("sessionSidebar.open"), icon: ExternalLink, action: () => store.showTask(task.id) },
    task.status === "open" ? { label: t("sessionSidebar.markDone"), icon: Check, action: () => store.updateTask(task.id, { status: "done" }) } : { label: t("sessionSidebar.reopen"), icon: Undo2, action: () => store.updateTask(task.id, { status: "open" }) },
    { label: t("sessionSidebar.copyTitle"), icon: Copy, action: () => copyText(task.title, t("sessionSidebar.titleCopied")) },
    { separator: true },
    { label: t("sessionSidebar.deleteTask"), icon: Trash2, danger: true, action: () => confirm(t("sessionSidebar.confirmDelete", { title: task.title })) && store.deleteTask(task.id) },
  ]);
}
const sessionsOf = (id: string) => store.sessions.filter((s) => s.taskId === id).length;
const pendingOf = (id: string) => store.pendingHandoffs.filter((h) => h.taskId === id && h.kind !== "message").length;
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" :aria-label="t('activity.tasks')">
    <form v-if="adding" class="px-3 py-1.5" @submit.prevent="addTask">
      <input v-model="newTask" @vue:mounted="$event.el.focus()" :placeholder="t('sessionSidebar.taskTitlePlaceholder')" class="h-8 w-full rounded-md border bg-background px-2 text-sm" @keydown.esc="adding = false" />
    </form>
    <div class="min-h-0 flex-1 overflow-y-auto pb-1">
      <p v-if="!store.wsTasks.length" class="px-3 py-2 text-sm text-muted-foreground">{{ t("sessionSidebar.noTask") }}</p>
      <button
        v-for="task in store.wsTasks"
        :key="task.id"
        type="button"
        class="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent/60"
        @click="store.showTask(task.id)"
        @contextmenu="taskMenu($event, task)"
      >
        <span :class="cn('min-w-0 flex-1 truncate', task.status === 'done' && 'text-muted-foreground line-through')">{{ task.title }}</span>
        <span v-if="pendingOf(task.id)" class="shrink-0 text-xs font-medium text-amber-300">{{ t("sessionSidebar.pendingHandoffs", { count: pendingOf(task.id) }) }}</span>
        <span class="shrink-0 text-xs text-muted-foreground">{{ t("sessionSidebar.taskSessions", { count: sessionsOf(task.id) }, sessionsOf(task.id)) }}</span>
      </button>
    </div>
  </section>
</template>
