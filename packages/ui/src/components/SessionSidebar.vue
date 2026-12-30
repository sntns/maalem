<script setup lang="ts">
import { ChevronRight, Plus, ShieldQuestion } from "@lucide/vue";
import { computed, ref } from "vue";
import LinkNotice from "./LinkNotice.vue";
import MessagesPanel from "./MessagesPanel.vue";
import SessionPicker from "./SessionPicker.vue";
import SidebarRepos from "./SidebarRepos.vue";
import TaskList from "./TaskList.vue";
import WorkspaceSelect from "./WorkspaceSelect.vue";
import { activePanel, CORE_ITEMS } from "@/lib/activity";
import { activityItems } from "@/extensions/host";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

/** A phone's list pages (sessions, a session's files, tasks, messages, an extension's panel); a desktop has the left column and pages (`NavColumn.vue`). */
const store = useMaalem();
const { t } = useI18n();
const adding = ref(false);
const extPanel = computed(() => activityItems.value.find((i) => i.key === activePanel.value && i.panel));
const title = computed(() => extPanel.value?.label ?? (activePanel.value === "explorer" ? t("session.files") : CORE_ITEMS.find((c) => c.key === activePanel.value)?.label ?? t("activity.sessions")));
</script>

<template>
  <aside class="flex h-full min-h-0 min-w-0 flex-1 flex-col border-r bg-card/40">
    <div class="window-bar flex h-10 shrink-0 items-center gap-2 border-b pl-3 pr-2">
      <span class="min-w-0 truncate text-sm font-semibold">{{ title }}</span>
      <button v-if="activePanel === 'tasks'" type="button" :class="cn('ml-auto flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-accent', adding && 'bg-accent')" :title="t('sessionSidebar.newTask')" @click="adding = !adding"><Plus class="size-3.5" /> {{ t("sessionPicker.newShort") }}</button>
    </div>

    <div class="flex border-b px-3 py-1.5"><WorkspaceSelect /></div>

    <LinkNotice v-if="store.linkHealth.state !== 'ok'" :health="store.linkHealth" class="justify-center border-b px-3 py-1.5" />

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

    <!-- the open session's files (a phone: its Files chip) -->
    <SidebarRepos v-else-if="activePanel === 'explorer'" only="session" />

    <!-- messages between sessions -->
    <MessagesPanel v-else-if="activePanel === 'messages'" class="px-4 pt-2" />

    <!-- tasks -->
    <div v-else-if="activePanel === 'tasks'" class="min-h-0 flex-1 overflow-y-auto px-4 pb-6"><TaskList v-model:adding="adding" /></div>

    <!-- sessions -->
    <SessionPicker v-else class="min-h-0 flex-1" />
  </aside>
</template>
