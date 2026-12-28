<script setup lang="ts">
import SelectMenu from "./SelectMenu.vue";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import PageShell from "./PageShell.vue";
import { CheckCircle2, History, RotateCcw, Trash2 } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import CoordinationPanel from "./CoordinationPanel.vue";
import DeliveryPanel from "./DeliveryPanel.vue";
import StateBadge from "./StateBadge.vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { askNewSession } from "@/lib/newsession";
import { useMaalem } from "@/stores/maalem";

const { t } = useI18n();
const store = useMaalem();
const task = computed(() => (store.view.kind === "task" ? store.tasks.find((t) => t.id === (store.view as { id: string }).id) : undefined));
const sessions = computed(() => store.sessions.filter((s) => s.taskId === task.value?.id));
const free = computed(() => store.sessions.filter((s) => !s.taskId));
const title = ref("");
const description = ref("");
watch(task, (t) => {
  title.value = t?.title ?? "";
  description.value = t?.description ?? "";
}, { immediate: true });

function saveText() {
  if (!task.value) return;
  const patch: { title?: string; description?: string } = {};
  if (title.value.trim() && title.value.trim() !== task.value.title) patch.title = title.value.trim();
  if (description.value !== task.value.description) patch.description = description.value;
  if (Object.keys(patch).length) store.updateTask(task.value.id, patch);
}
function toggleRepo(id: string) {
  const t = task.value!;
  store.updateTask(t.id, { repoIds: t.repoIds.includes(id) ? t.repoIds.filter((x) => x !== id) : [...t.repoIds, id] });
}
const confirmDelete = ref(false);
</script>

<template>
  <PageShell v-if="task">
    <template #title>
      <Input v-model="title" class="-ml-2 h-9 min-w-0 flex-1 border-transparent bg-transparent px-2 text-[1.3125rem] font-semibold tracking-tight shadow-none hover:border-input focus-visible:border-input dark:bg-transparent" :aria-label="t('sessionSidebar.taskTitle')" @blur="saveText" @keydown.enter="($event.target as HTMLInputElement).blur()" />
    </template>
    <template #actions>
      <Badge :variant="task.status === 'done' ? 'secondary' : 'outline'">{{ task.status === "done" ? t("taskView.done") : t("taskView.open") }}</Badge>
    </template>
      <Textarea v-model="description" rows="3" :placeholder="t('taskView.descriptionPlaceholder')" class="mt-4 text-sm" @blur="saveText" />

      <PageSection :title="t('taskView.reposTitle')" :hint="t('taskView.reposHelp')" :empty="store.wsRepos.length ? undefined : t('taskView.noRepos')">
        <PageRow v-for="r in store.wsRepos" :key="r.id" compact :label="r.name"><Switch :model-value="task.repoIds.includes(r.id)" :aria-label="r.name" @update:model-value="toggleRepo(r.id)" /></PageRow>
      </PageSection>

      <PageSection :title="t('taskView.sessionsTitle', { count: sessions.length })" :empty="sessions.length ? undefined : t('taskView.noSessions')">
        <!-- the session is written where its transcript will be (NewSessionView), already attached to this task -->
        <template #action>
          <SelectMenu v-if="free.length" class="w-48 rounded-lg text-[0.8125rem] max-md:w-32" model-value="" :label="t('taskView.attach')" :placeholder="t('taskView.attach')" :options="free.map((s) => ({ value: s.id, label: s.title }))" @update:model-value="store.setSessionTask($event, task!.id)" />
          <Button size="sm" variant="outline" :title="t('taskView.newSessionTitle')" @click="askNewSession(task.id)">{{ t("newSession.newSession") }}</Button>
        </template>
        <button v-for="s in sessions" :key="s.id" type="button" class="flex min-h-11 w-full items-center gap-3 px-4 py-1.5 text-left first:rounded-t-xl last:rounded-b-xl hover:bg-accent/50" @click="store.select(s.id)">
          <StateBadge :state="s.state" />
          <span class="min-w-0 flex-1 truncate text-[0.84375rem]">{{ s.title }}</span>
          <Badge v-for="m in s.mounts" :key="m.name" variant="outline" class="font-mono text-[0.625rem]">{{ m.name }}</Badge>
          <span v-if="s.pendingApprovals" class="text-xs text-amber-400">{{ t("taskView.approvals", { count: s.pendingApprovals }, s.pendingApprovals) }}</span>
        </button>
      </PageSection>

      <CoordinationPanel :key="task.id" class="mt-7" :task-id="task.id" />

      <DeliveryPanel :key="`d-${task.id}`" class="mt-7" :task-id="task.id" :task-title="task.title" />

      <div class="flex items-center flex-wrap gap-2 mt-7 border-t pt-4">
        <Button v-if="task.status === 'open'" size="sm" variant="outline" @click="store.updateTask(task.id, { status: 'done' })"><CheckCircle2 class="size-4" /> {{ t("taskView.markDone") }}</Button>
        <Button v-else size="sm" variant="outline" @click="store.updateTask(task.id, { status: 'open' })"><RotateCcw class="size-4" /> {{ t("taskView.reopen") }}</Button>
        <Button size="sm" variant="outline" @click="store.view = { kind: 'audit', scope: { task: task.id } }"><History class="size-4" /> {{ t("taskView.history") }}</Button>
        <template v-if="!confirmDelete">
          <Button size="sm" variant="ghost" class="ml-auto text-muted-foreground" @click="confirmDelete = true"><Trash2 class="size-4" /> {{ t("taskView.delete") }}</Button>
        </template>
        <template v-else>
          <span class="ml-auto text-xs text-muted-foreground">{{ t("taskView.deleteNote") }}</span>
          <Button size="sm" variant="destructive" @click="store.deleteTask(task.id)">{{ t("taskView.confirm") }}</Button>
          <Button size="sm" variant="ghost" @click="confirmDelete = false">{{ t("common.cancel") }}</Button>
        </template>
      </div>
  </PageShell>
</template>
