<script setup lang="ts">
import { Copy, FolderOpen, FolderSearch, GitCompareArrows, X } from "@lucide/vue";
import { INPUT_PLACEHOLDER as PLACEHOLDER, recipeAsksInput } from "@maalem/protocol";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import AgentSelect from "./AgentSelect.vue";
import FileTab from "./FileTab.vue";
import FolderPicker from "./FolderPicker.vue";
import PageField from "./PageField.vue";
import PageForm from "./PageForm.vue";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import SettingRow from "./SettingRow.vue";
import SidebarRepos from "./SidebarRepos.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { copyText, type MenuItem } from "@/lib/contextmenu";
import { shortHome } from "@/lib/history";
import { allPreviewEntries } from "@/lib/preview";
import { enabledPreviewKeys } from "@/lib/previewtabs";
import { otherSettings, settingsOfSection } from "@/lib/workspacepage";
import { useMaalem } from "@/stores/maalem";

/** The Workspace page's first tab: the repositories, how a new session starts, the recipes, the Preview's tabs, and the workspace itself. */
defineProps<{ found?: string }>();
const { t } = useI18n();
const store = useMaalem();
const ws = computed(() => store.workspace!);

// ---- repositories
const addingRepo = ref(false);
const picking = ref(false);
const path = ref("");
const available = computed(() => store.repos.filter((r) => !ws.value.repoIds.includes(r.id)));
const sessionsOn = (repoId: string) => store.wsSessions.filter((s) => s.mounts.some((m) => m.repoId === repoId)).length;
// what the repositories' own folders hold is read when the page opens
watch(() => ws.value.repoIds.join(), () => store.wsRepos.forEach((r) => store.refreshRepo(r.id)), { immediate: true });
function repoState(repoId: string): string {
  const files = store.repoFiles[repoId];
  const n = Object.keys(files?.changed ?? {}).length;
  const git = !files ? "" : n ? t("workspacePage.uncommitted", { count: n }, n) : t("workspacePage.clean");
  const sessions = sessionsOn(repoId);
  return [sessions ? t("workspaceView.sessionsCount", { count: sessions }, sessions) : "", git].filter(Boolean).join(", ");
}
function addRepo(what: { path: string } | { repoId: string }) {
  store.addWorkspaceRepo(ws.value.id, what);
  path.value = "";
  addingRepo.value = picking.value = false;
}
function repoMenu(r: (typeof store.wsRepos)[number]): (MenuItem | false)[] {
  return [
    { label: t("workspacePage.browse"), icon: FolderSearch, action: () => (browsing.value = true) },
    store.isAdmin && { label: t("workspacePage.folderChanges"), icon: GitCompareArrows, action: () => store.showExternal(store.historyAgent) },
    { label: t("workspacePage.copyPath"), icon: Copy, action: () => copyText(r.path) },
    { separator: true },
    store.isAdmin && { label: t("workspaceView.removeRepo"), icon: X, danger: true, disabled: sessionsOn(r.id) > 0, ...(sessionsOn(r.id) ? { hint: t("workspaceView.usedBySession") } : {}), action: () => store.removeWorkspaceRepo(ws.value.id, r.id) },
  ];
}
/** Browsing the repositories' own folders, read-only: the tree and the file picked, in place. */
const browsing = ref(false);
const browsed = ref<{ repoId: string; path: string } | null>(null);
const pickFile = (repoId: string, file: string) => (browsed.value = { repoId, path: file });

// ---- recipes
const addingRecipe = ref(false);
const blank = () => ({ name: "", description: "", agent: "", model: "", mode: "", prompt: "", taskTitle: "" });
const recipe = ref(blank());
const recipeOk = computed(() => !!recipe.value.name.trim() && !!(recipe.value.agent || recipe.value.model.trim() || recipe.value.mode.trim() || recipe.value.prompt.trim() || recipe.value.taskTitle.trim()));
function addRecipe() {
  const r = recipe.value;
  store.addRecipe({ name: r.name.trim(), ...(r.description.trim() ? { description: r.description.trim() } : {}), ...(r.agent ? { agent: r.agent } : {}), ...(r.model.trim() ? { model: r.model.trim() } : {}), ...(r.mode.trim() ? { mode: r.mode.trim() } : {}), ...(r.prompt.trim() ? { prompt: r.prompt } : {}), ...(r.taskTitle.trim() ? { taskTitle: r.taskTitle.trim() } : {}) });
  recipe.value = blank();
  addingRecipe.value = false;
}
const agentLabel = (id: string) => store.agents.find((a) => a.id === id)?.label ?? id;
const recipeText = (r: (typeof store.wsRecipes)[number]) =>
  [r.description, r.agent && agentLabel(r.agent), r.model, r.mode && t("workspaceView.recipeMode", { mode: r.mode }), r.taskTitle && t("workspaceView.recipeTask", { title: r.taskTitle }), recipeAsksInput(r) && t("workspaceView.recipeAsksInput"), r.prompt && `« ${r.prompt} »`].filter(Boolean).join(" · ");

// ---- the Preview's tabs
const allKeys = computed(() => allPreviewEntries.value.map((e) => e.key));
const enabledKeys = computed(() => enabledPreviewKeys(store.setting<string>("preview.tabs"), allKeys.value));
const last = (key: string) => enabledKeys.value.length === 1 && enabledKeys.value.includes(key);
function togglePreview(key: string) {
  const next = enabledKeys.value.includes(key) ? enabledKeys.value.filter((k) => k !== key) : allKeys.value.filter((k) => k === key || enabledKeys.value.includes(k));
  store.setSetting("workspace", "preview.tabs", next.length === allKeys.value.length ? null : next.join(","));
}

// ---- the workspace itself
const name = ref("");
watch(() => ws.value.name, (n) => (name.value = n), { immediate: true });
function rename() {
  const n = name.value.trim();
  if (n && n !== ws.value.name) store.renameWorkspace(ws.value.id, n);
  else name.value = ws.value.name;
}
const inUse = computed(() => store.wsSessions.length + store.wsTasks.length > 0);
const confirmDelete = ref(false);
const others = computed(() => otherSettings(store.settingSchema));
</script>

<template>
  <FolderPicker v-if="picking" @pick="addRepo({ path: $event })" @close="picking = false" />

  <PageSection :title="t('workspacePage.sections.repos')" place="repos" :empty="store.wsRepos.length || addingRepo ? undefined : t('workspaceView.noRepos')">
    <template v-if="store.isAdmin" #action><Button size="sm" variant="outline" :aria-expanded="addingRepo" @click="addingRepo = !addingRepo">{{ t("workspacePage.addRepo") }}</Button></template>
    <template v-if="addingRepo" #form>
      <PageForm :submit="t('workspaceView.add')" :disabled="!path.trim()" @submit="addRepo({ path: path.trim() })" @cancel="addingRepo = false">
        <PageField :label="t('workspacePage.repoPath')" wide>
          <div class="flex gap-2"><Input v-model="path" :placeholder="t('workspaceView.pathPlaceholder')" class="bg-background text-[0.8125rem] dark:bg-background" /><Button type="button" variant="outline" @click="picking = true"><FolderOpen class="size-4" /> {{ t("workspaceView.pickFolder") }}</Button></div>
        </PageField>
        <PageField v-if="available.length" :label="t('workspaceView.known')" wide>
          <div class="flex flex-wrap gap-1.5"><Button v-for="r in available" :key="r.id" type="button" size="xs" variant="outline" :title="r.path" @click="addRepo({ repoId: r.id })">{{ r.name }}</Button></div>
        </PageField>
      </PageForm>
    </template>
    <PageRow v-for="r in store.wsRepos" :key="r.id" :label="r.name" :menu="repoMenu(r)">
      <template #hint><span class="block truncate" :title="r.path">{{ shortHome(r.path) }}</span></template>
      <span class="max-w-40 text-right text-[0.8125rem] text-muted-foreground md:max-w-none">{{ repoState(r.id) }}</span>
    </PageRow>
  </PageSection>
  <PageSection v-if="browsing" :title="t('workspacePage.browse')" bare :hint="t('workspacePage.pickAFile')">
    <template #action><Button size="sm" variant="ghost" @click="browsing = false">{{ t("common.close") }}</Button></template>
    <div class="grid h-[32rem] min-h-0 grid-cols-1 grid-rows-[1fr_1fr] overflow-hidden rounded-xl border md:grid-cols-[15rem_1fr] md:grid-rows-1">
      <div class="flex min-h-0 flex-col border-b md:border-b-0 md:border-r"><SidebarRepos only="repos" :pick="pickFile" /></div>
      <div class="min-h-0 min-w-0"><FileTab v-if="browsed" :key="`${browsed.repoId}:${browsed.path}`" scope="repo" :owner="browsed.repoId" :path="browsed.path" :pick="pickFile" /></div>
    </div>
  </PageSection>

  <PageSection :title="t('workspacePage.sections.start')" place="start">
    <SettingRow v-for="d in settingsOfSection('start', store.settingSchema)" :key="d.key" :def="d" scope="workspace" :found="found === d.key" />
  </PageSection>

  <PageSection :title="t('workspacePage.sections.recipes')" place="recipes" :empty="store.wsRecipes.length || addingRecipe ? undefined : t('workspaceView.noRecipes')">
    <template v-if="store.isAdmin" #action><Button size="sm" variant="outline" :aria-expanded="addingRecipe" @click="addingRecipe = !addingRecipe">{{ t("workspaceView.addRecipe") }}</Button></template>
    <template v-if="addingRecipe" #form>
      <PageForm :submit="t('workspaceView.add')" :disabled="!recipeOk" @submit="addRecipe" @cancel="addingRecipe = false">
        <PageField :label="t('workspaceView.recipeName')"><Input v-model="recipe.name" :placeholder="t('workspaceView.recipeNameExample')" class="bg-background text-[0.8125rem] dark:bg-background" /></PageField>
        <PageField :label="t('workspaceView.recipeDescription')"><Input v-model="recipe.description" class="bg-background text-[0.8125rem] dark:bg-background" /></PageField>
        <PageField :label="t('workspaceView.recipePrompt')" wide :hint="t('workspaceView.recipesHelp', { placeholder: PLACEHOLDER })"><Textarea v-model="recipe.prompt" rows="3" class="bg-background text-[0.8125rem] dark:bg-background" :placeholder="t('workspaceView.recipePromptExample', { placeholder: PLACEHOLDER })" /></PageField>
        <PageField :label="t('newSession.agent')"><AgentSelect v-model="recipe.agent" :agents="store.agents" :empty="t('workspaceView.defaultAgent')" class="[&>button]:rounded-lg [&>button]:text-[0.8125rem]" /></PageField>
        <PageField :label="t('workspaceView.recipeModel')"><Input v-model="recipe.model" :placeholder="t('workspaceView.agentsOwn')" class="bg-background text-[0.8125rem] dark:bg-background" /></PageField>
        <PageField :label="t('workspaceView.recipeModeField')"><Input v-model="recipe.mode" list="recipe-modes" :placeholder="t('workspaceView.workspacesOwn')" class="bg-background text-[0.8125rem] dark:bg-background" /><datalist id="recipe-modes"><option value="plan" /><option value="acceptEdits" /><option value="default" /></datalist></PageField>
        <PageField :label="t('workspaceView.recipeTaskField')"><Input v-model="recipe.taskTitle" :placeholder="t('page.none')" class="bg-background text-[0.8125rem] dark:bg-background" /></PageField>
      </PageForm>
    </template>
    <PageRow v-for="r in store.wsRecipes" :key="r.id" :label="r.name" :menu="store.isAdmin ? [{ label: t('workspaceView.deleteRecipe'), icon: X, danger: true, action: () => store.deleteRecipe(r.id) }] : undefined">
      <template #hint><span class="line-clamp-2" :title="recipeText(r)">{{ recipeText(r) }}</span></template>
    </PageRow>
  </PageSection>

  <PageSection :title="t('workspacePage.sections.preview')" place="preview" :hint="t('workspaceView.previewHint')">
    <div data-place="preview.tabs" class="grid md:grid-cols-2">
      <PageRow v-for="(e, i) in allPreviewEntries" :key="e.key" compact :label="e.label" :class="[i > 0 && 'max-md:border-t', i > 1 && 'md:border-t', i % 2 === 0 && 'md:border-r', 'border-border/80']">
        <Switch :model-value="enabledKeys.includes(e.key)" :disabled="!store.isAdmin || last(e.key)" :aria-label="e.label" :title="last(e.key) ? t('workspaceView.previewLast') : undefined" @update:model-value="togglePreview(e.key)" />
      </PageRow>
    </div>
  </PageSection>

  <PageSection v-if="others.length" :title="t('settingsView.groups.other')">
    <SettingRow v-for="d in others" :key="d.key" :def="d" scope="workspace" :found="found === d.key" />
  </PageSection>

  <PageSection :title="t('workspacePage.sections.workspace')" place="workspace">
    <PageRow field :label="t('workspacePage.name')" :hint="t('workspacePage.nameHint')">
      <Input v-model="name" class="w-full rounded-lg bg-background text-[0.8125rem] dark:bg-background" :aria-label="t('workspacePage.name')" :disabled="!store.isAdmin" @blur="rename" @keydown.enter="($event.target as HTMLInputElement).blur()" @keydown.esc="name = ws.name" />
    </PageRow>
    <PageRow v-if="store.isAdmin" :label="t('workspaceView.deleteWorkspace')" :hint="inUse ? t('workspaceView.notEmpty') : confirmDelete ? t('workspaceView.deleteConfirm', { name: ws.name }) : t('workspaceView.deleteHint')">
      <div class="flex gap-2">
        <Button v-if="!confirmDelete" size="sm" variant="outline" class="text-red-400" :disabled="inUse" @click="confirmDelete = true">{{ t("workspaceView.delete") }}</Button>
        <template v-else>
          <Button size="sm" variant="ghost" @click="confirmDelete = false">{{ t("common.cancel") }}</Button>
          <Button size="sm" variant="destructive" @click="(store.deleteWorkspace(ws.id), (confirmDelete = false))">{{ t("workspaceView.delete") }}</Button>
        </template>
      </div>
    </PageRow>
  </PageSection>
</template>
