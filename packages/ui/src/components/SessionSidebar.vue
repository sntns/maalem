<script setup lang="ts">
import { Check, ChevronRight, Copy, ExternalLink, PanelLeftClose, Plus, ShieldQuestion, Trash2, Undo2, X } from "@lucide/vue";
import { computed, ref } from "vue";
import AttentionList from "./AttentionList.vue";
import MessagesPanel from "./MessagesPanel.vue";
import NewSessionForm from "./NewSessionForm.vue";
import SessionPicker from "./SessionPicker.vue";
import SidebarRepos from "./SidebarRepos.vue";
import WorkspaceSelect from "./WorkspaceSelect.vue";
import { copyText, openMenu } from "@/lib/contextmenu";
import { activePanel, CORE_ITEMS } from "@/lib/activity";
import { activityItems } from "@/extensions/host";
import { sidebarOpen } from "@/lib/layout";
import { newSessionOpen } from "@/lib/newsession";
import { isMobile } from "@/lib/mobile";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

const store = useMaalem();
const { t } = useI18n();
const newTask = ref("");
const adding = ref(false);
const extPanel = computed(() => activityItems.value.find((i) => i.key === activePanel.value && i.panel));
const title = computed(() => extPanel.value?.label ?? (isMobile.value && activePanel.value === "explorer" ? t("session.files") : undefined) ?? CORE_ITEMS.find((c) => c.key === activePanel.value)?.label ?? t("activity.sessions"));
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
  <aside class="flex h-full min-h-0 min-w-0 flex-1 flex-col border-r bg-card/40">
    <div class="window-bar flex h-10 shrink-0 items-center gap-2 border-b pl-3 pr-2">
      <WorkspaceSelect v-if="activePanel === 'explorer' && !isMobile && store.workspaces.length" />
      <span v-else class="min-w-0 truncate text-sm font-semibold">{{ title }}</span>
      <!-- what the repositories' own folders hold that main does not (admins) -->
      <button v-if="activePanel === 'explorer' && !isMobile && store.isAdmin && store.wsRepos.length" type="button" :class="cn('ml-auto shrink-0 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground', store.view.kind === 'external' && !store.view.id && 'bg-accent text-foreground')" :title="t('explorer.changesTitle')" @click="store.showExternal(store.historyAgent)">{{ t("explorer.changes") }}</button>
      <button v-if="activePanel === 'tasks'" type="button" :class="cn('ml-auto flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-accent', adding && 'bg-accent')" :title="t('sessionSidebar.newTask')" @click="adding = !adding"><Plus class="size-3.5" /> {{ t("sessionPicker.newShort") }}</button>
      <button v-if="!isMobile" type="button" :class="cn('rounded p-1 text-muted-foreground hover:bg-accent', activePanel !== 'tasks' && !(activePanel === 'explorer' && !isMobile && store.isAdmin && store.wsRepos.length) && 'ml-auto')" :title="t('sessionSidebar.hidePanel')" :aria-label="t('sessionSidebar.hidePanel')" @click="sidebarOpen = false">
        <PanelLeftClose class="size-4" />
      </button>
    </div>

    <div v-if="isMobile" class="flex border-b px-3 py-1.5"><WorkspaceSelect /></div>

    <div v-if="store.pendingTotal" class="flex items-center gap-2 border-b bg-amber-500/10 px-4 py-2 text-xs text-amber-300">
      <ShieldQuestion class="size-4" />
      {{ t("sessionSidebar.pendingApprovals", { count: store.pendingTotal }) }}
    </div>
    <button v-if="store.pendingHandoffs.length && activePanel !== 'messages'" type="button" class="flex min-h-9 shrink-0 items-center gap-2 border-b bg-sky-500/10 px-4 py-2 text-left text-xs text-sky-300 hover:bg-sky-500/20" @click="store.openHandoff(store.pendingHandoffs[0]!)">
      <ShieldQuestion class="size-4" />
      <span class="min-w-0 flex-1">{{ t("sessionSidebar.pendingHandoffs", { count: store.pendingHandoffs.length }) }}</span>
      <ChevronRight class="size-4" />
    </button>

    <p v-if="!store.workspace && !extPanel" class="px-4 py-3 text-xs text-muted-foreground">{{ t("sessionSidebar.chooseWorkspace") }}</p>

    <!-- an extension's own panel -->
    <div v-else-if="extPanel" class="min-h-0 flex-1 overflow-y-auto"><component :is="extPanel.panel" :key="extPanel.key" :api="extPanel.api" /></div>

    <template v-else-if="activePanel === 'explorer' && !isMobile">
      <!-- the workspace: its files (the open session's, or the repositories' own folders) -->
      <section v-if="newSessionOpen" class="shrink-0 border-b" :aria-label="t('sessionPicker.newSession')">
        <div class="flex h-9 items-center gap-1 pl-3 pr-2 text-[0.8125rem] font-medium">
          {{ t("sessionPicker.newSession") }}
          <button type="button" class="ml-auto rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground" :title="t('common.close')" :aria-label="t('common.close')" @click="newSessionOpen = false"><X class="size-3.5" /></button>
        </div>
        <NewSessionForm class="border-t-0 px-3 pb-2" @keydown.esc="!$event.defaultPrevented && (newSessionOpen = false)" @created="newSessionOpen = false" />
      </section>
      <SidebarRepos />
    </template>
    <SidebarRepos v-else-if="activePanel === 'explorer'" />

    <!-- messages between sessions -->
    <MessagesPanel v-else-if="activePanel === 'messages'" />

    <!-- tasks -->
    <section v-else-if="activePanel === 'tasks'" class="flex min-h-0 flex-1 flex-col">
      <form v-if="adding" class="px-3 py-1.5" @submit.prevent="addTask">
        <input v-model="newTask" @vue:mounted="$event.el.focus()" :placeholder="t('sessionSidebar.taskTitlePlaceholder')" class="h-7 w-full rounded-md border bg-background px-2 text-xs" @keydown.esc="adding = false" />
      </form>
      <div class="min-h-0 flex-1 overflow-y-auto pb-1">
        <p v-if="!store.wsTasks.length" class="px-3 py-2 text-xs text-muted-foreground">{{ t("sessionSidebar.noTask") }}</p>
        <button
          v-for="task in store.wsTasks"
          :key="task.id"
          type="button"
          :class="cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-accent/50', store.view.kind === 'task' && store.view.id === task.id && 'bg-accent hover:bg-accent')"
          @click="store.showTask(task.id)"
          @contextmenu="taskMenu($event, task)"
        >
          <span :class="cn('truncate', task.status === 'done' && 'text-muted-foreground line-through')">{{ task.title }}</span>
          <span v-if="pendingOf(task.id)" class="ml-auto shrink-0 rounded bg-sky-500/20 px-1 text-sky-300">{{ pendingOf(task.id) }}</span>
          <span :class="cn('shrink-0 text-muted-foreground', !pendingOf(task.id) && 'ml-auto')">{{ sessionsOf(task.id) }}</span>
        </button>
      </div>
    </section>

    <!-- sessions (phone list page; on a desktop they live in the activity bar) -->
    <SessionPicker v-else class="min-h-0 flex-1" />
    <AttentionList v-if="!isMobile && !extPanel" class="mt-auto max-h-[40%] shrink-0 border-t" @picked="store.openAttention" />
  </aside>
</template>
