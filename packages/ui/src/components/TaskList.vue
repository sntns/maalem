<script setup lang="ts">
import { Check, Copy, ExternalLink, Trash2, Undo2 } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import PageForm from "./PageForm.vue";
import PageField from "./PageField.vue";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import { Input } from "@/components/ui/input";
import { copyText, type MenuItem } from "@/lib/contextmenu";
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
function menuOf(task: (typeof store.wsTasks)[number]): MenuItem[] {
  return [
    { label: t("sessionSidebar.open"), icon: ExternalLink, action: () => store.showTask(task.id) },
    task.status === "open" ? { label: t("sessionSidebar.markDone"), icon: Check, action: () => store.updateTask(task.id, { status: "done" }) } : { label: t("sessionSidebar.reopen"), icon: Undo2, action: () => store.updateTask(task.id, { status: "open" }) },
    { label: t("sessionSidebar.copyTitle"), icon: Copy, action: () => copyText(task.title, t("sessionSidebar.titleCopied")) },
    { separator: true },
    { label: t("sessionSidebar.deleteTask"), icon: Trash2, danger: true, action: () => void (confirm(t("sessionSidebar.confirmDelete", { title: task.title })) && store.deleteTask(task.id)) },
  ];
}
const groups = computed(() => [{ key: "open" as const, tasks: store.wsTasks.filter((x) => x.status !== "done") }, { key: "done" as const, tasks: store.wsTasks.filter((x) => x.status === "done") }].filter((g) => g.tasks.length || (g.key === "open" && (adding.value || !store.wsTasks.length))));
const sessionsOf = (id: string) => store.sessions.filter((s) => s.taskId === id).length;
const pendingOf = (id: string) => store.pendingHandoffs.filter((h) => h.taskId === id && h.kind !== "message").length;
</script>

<template>
  <div>
    <PageSection v-for="(g, i) in groups" :key="g.key" :title="store.wsTasks.length ? t(`sessionSidebar.tasks.${g.key}`) : undefined" :empty="g.tasks.length || adding ? undefined : t('sessionSidebar.noTask')">
      <template v-if="$slots.action && !i" #action><slot name="action" /></template>
      <template v-if="adding && g.key === 'open'" #form>
        <PageForm :submit="t('sessionSidebar.newTask')" :disabled="!newTask.trim()" @submit="addTask" @cancel="adding = false">
          <PageField :label="t('sessionSidebar.taskTitle')" wide><Input v-model="newTask" :placeholder="t('sessionSidebar.taskTitlePlaceholder')" class="bg-background text-[0.8125rem] dark:bg-background" /></PageField>
        </PageForm>
      </template>
      <PageRow v-for="task in g.tasks" :key="task.id" compact :menu="menuOf(task)" class="relative first:rounded-t-xl last:rounded-b-xl hover:bg-accent/50">
        <!-- the whole line opens the task; its menu stays above -->
        <template #label><button type="button" :class="cn('min-w-0 truncate text-left outline-none after:absolute after:inset-0 focus-visible:underline', task.status === 'done' && 'text-muted-foreground')" @click="store.showTask(task.id)">{{ task.title }}</button></template>
        <span class="flex items-center gap-3 text-[0.8125rem] text-muted-foreground"><span v-if="pendingOf(task.id)" class="font-medium text-amber-300">{{ t("sessionSidebar.pendingHandoffs", { count: pendingOf(task.id) }) }}</span>{{ t("sessionSidebar.taskSessions", { count: sessionsOf(task.id) }, sessionsOf(task.id)) }}</span>
      </PageRow>
    </PageSection>
  </div>
</template>
