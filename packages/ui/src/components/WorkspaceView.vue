<script setup lang="ts">
import SelectMenu from "./SelectMenu.vue";
import PageShell from "./PageShell.vue";
import AgentSelect from "./AgentSelect.vue";
import FileTab from "./FileTab.vue";
import SettingRow from "./SettingRow.vue";
import SidebarRepos from "./SidebarRepos.vue";
import WorkspaceSelect from "./WorkspaceSelect.vue";
import { ChevronRight, FolderGit2, FolderOpen, FolderSearch, Plus, RotateCcw, Trash2, TriangleAlert, X } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { allPreviewEntries } from "@/lib/preview";
import { enabledPreviewKeys } from "@/lib/previewtabs";
import { describeRule, toolLabel } from "@/lib/protocolText";
import { inheritedBelow } from "@/lib/settingscope";
import { INPUT_PLACEHOLDER as PLACEHOLDER, isUnattendedMode, recipeAsksInput, TOOL_KINDS, type RuleAction, type RuleScope, type ToolKind } from "@maalem/protocol";
import FolderPicker from "./FolderPicker.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { askNewSession } from "@/lib/newsession";
import { openThread } from "@/lib/thread";
import { isMobile } from "@/lib/mobile";
import { cn } from "@/lib/utils";
import { WORKSPACE_SECTIONS, sectionOf, settingsOfSection, type WorkspaceSection } from "@/lib/workspacepage";
import { useMaalem } from "@/stores/maalem";

const { t, te } = useI18n();
const store = useMaalem();
const ws = computed(() => store.workspace);
const name = ref("");
const picking = ref(false);
const path = ref("");
const confirmDelete = ref(false);
watch(ws, (w) => (name.value = w?.name ?? ""), { immediate: true });

const available = computed(() => store.repos.filter((r) => !ws.value?.repoIds.includes(r.id)));
const usage = computed(() => store.wsSessions.length + store.wsTasks.length);

const rule = ref<{ tool: ToolKind | "*"; scope: RuleScope; action: RuleAction }>({ tool: "read", scope: "worktree", action: "allow" });
const recipe = ref({ name: "", description: "", agent: "", model: "", mode: "", prompt: "", taskTitle: "" });
const recipeOk = computed(() => !!recipe.value.name.trim() && !!(recipe.value.agent || recipe.value.model.trim() || recipe.value.mode.trim() || recipe.value.prompt.trim() || recipe.value.taskTitle.trim()));
function addRecipe() {
  if (!recipeOk.value) return;
  const r = recipe.value;
  store.addRecipe({ name: r.name.trim(), ...(r.description.trim() ? { description: r.description.trim() } : {}), ...(r.agent ? { agent: r.agent } : {}), ...(r.model.trim() ? { model: r.model.trim() } : {}), ...(r.mode.trim() ? { mode: r.mode.trim() } : {}), ...(r.prompt.trim() ? { prompt: r.prompt } : {}), ...(r.taskTitle.trim() ? { taskTitle: r.taskTitle.trim() } : {}) });
  recipe.value = { name: "", description: "", agent: "", model: "", mode: "", prompt: "", taskTitle: "" };
}
const agentLabel = (id: string) => store.agents.find((a) => a.id === id)?.label ?? id;
const check = ref({ name: "", command: "" });
function addCheck() {
  if (!check.value.name.trim() || !check.value.command.trim()) return;
  store.addCheck(check.value.name.trim(), check.value.command.trim());
  check.value = { name: "", command: "" };
}
function addRule() {
  store.addRule({ ...rule.value });
}

function rename() {
  const n = name.value.trim();
  if (ws.value && n && n !== ws.value.name) store.renameWorkspace(ws.value.id, n);
}
function addPath() {
  if (!ws.value || !path.value.trim()) return;
  store.addWorkspaceRepo(ws.value.id, { path: path.value.trim() });
  path.value = "";
}
function picked(p: string) {
  picking.value = false;
  if (ws.value) store.addWorkspaceRepo(ws.value.id, { path: p });
}

/** `sessions.defaultMode` for this workspace: its own value, else what the application (or the default) gives. */
const MODE_KEY = "sessions.defaultMode";
const modeDef = computed(() => store.settingSchema.find((d) => d.key === MODE_KEY));
const modeOptions = computed(() => (modeDef.value?.type === "enum" ? modeDef.value.options : []));
const modeLabel = (value: string) => t(`settingDefs.sessions.defaultMode.options.${value}`);
const ownMode = computed(() => (ws.value ? store.settingsWs[ws.value.id]?.[MODE_KEY] : undefined) as string | undefined);
const inheritedMode = computed(() => (modeDef.value ? inheritedBelow(modeDef.value, "workspace", { application: store.settingsApp, user: store.settingsUser }) : undefined));
const modeInForce = computed(() => ownMode.value ?? String(inheritedMode.value?.value ?? "default"));
function setMode(value: string) {
  if (!store.isAdmin || value === modeInForce.value) return;
  store.setSetting("workspace", MODE_KEY, value);
}

/** The page shows one section at a time (`lib/workspacepage.ts`); a phone shows the list of sections first. */
const asked = computed(() => (store.view.kind === "workspace" ? store.view.section : undefined));
const section = computed<WorkspaceSection>(() => sectionOf(asked.value));
const showList = computed(() => !isMobile.value || !asked.value);
const showSection = computed(() => !isMobile.value || !!asked.value);
function go(key: WorkspaceSection) {
  if (key === "team") return void (store.view = { kind: "team" }); // the team has its own page
  store.showWorkspace(key);
}
const sectionLabel = (key: WorkspaceSection) => t(`workspacePage.sections.${key}`);
const sectionSettings = computed(() => settingsOfSection(section.value, store.settingSchema));

/** What a setting is set to here, as words (its option's label for a choice). */
function settingText(key: string): string {
  const d = store.settingSchema.find((x) => x.key === key);
  const v = store.setting(key);
  if (!d) return String(v ?? "");
  if (d.type === "boolean") return v ? t("settingsView.yes") : t("settingsView.no");
  if (d.type === "enum") return te(`settingDefs.${key}.options.${v}`) ? t(`settingDefs.${key}.options.${v}`) : (d.options.find((o) => o.value === v)?.label ?? String(v));
  return v === "" || v === 0 ? t("workspacePage.none") : String(v);
}
/** The overview's "how sessions behave here": one line each, a click opens its section. */
const behaviour = computed(() => [
  { section: "start" as const, label: t("workspacePage.rows.mode"), value: modeLabel(modeInForce.value) },
  { section: "messages" as const, label: t("workspacePage.rows.messages"), value: settingText("coordination.delivery") },
  { section: "rules" as const, label: t("workspacePage.rows.rules"), value: t("workspacePage.count", { count: store.wsRules.length }, store.wsRules.length) },
  { section: "checks" as const, label: t("workspacePage.rows.checks"), value: store.wsChecks.length ? store.wsChecks.map((c) => c.name).join(", ") + (store.setting("checks.requireForMerge") ? ` · ${t("workspacePage.requiredToMerge")}` : "") : t("workspacePage.none") },
  { section: "budgets" as const, label: t("workspacePage.rows.budget"), value: settingText("budget.weekly.cost") },
  { section: "security" as const, label: t("workspacePage.rows.confinement"), value: settingText("agents.confinement") },
]);
const sessionsOn = (repoId: string) => store.wsSessions.filter((s) => s.mounts.some((m) => m.repoId === repoId));
const sessionsOf = (repoId: string) => sessionsOn(repoId).length;
const uncommitted = (repoId: string) => Object.keys(store.repoFiles[repoId]?.changed ?? {}).length;
// the overview tells what the repositories' own folders hold: read them when it opens
watch([section, () => ws.value?.repoIds.join()], ([s]) => s === "overview" && store.wsRepos.forEach((r) => store.refreshRepo(r.id)), { immediate: true });

/** Browsing a repository's own folder, read-only, in the Repositories section. */
const browsing = ref(false);
const browsed = ref<{ repoId: string; path: string } | null>(null);
const pickFile = (repoId: string, path: string) => (browsed.value = { repoId, path });

const enabledKeys = computed(() => enabledPreviewKeys(store.setting<string>("preview.tabs"), allPreviewEntries.value.map((e) => e.key)));
function togglePreview(key: string) {
  const all = allPreviewEntries.value.map((e) => e.key);
  const next = enabledKeys.value.includes(key) ? enabledKeys.value.filter((k) => k !== key) : all.filter((k) => k === key || enabledKeys.value.includes(k));
  store.setSetting("workspace", "preview.tabs", next.length === all.length ? null : next.join(","));
}
</script>

<template>
  <div v-if="ws" class="flex h-full min-h-0">
    <!-- the sections, VS Code settings-like; a phone shows them as a list first -->
    <nav v-if="showList" :class="cn('flex shrink-0 flex-col gap-px overflow-y-auto border-r bg-card/40 p-2', isMobile ? 'w-full border-r-0' : 'w-56')" :aria-label="t('workspacePage.sectionsLabel')">
      <div v-if="isMobile" class="flex min-h-10 items-center px-1"><WorkspaceSelect /></div>
      <!-- the column beside names the workspace; this bar keeps the window's buttons off the sections when there is no column -->
      <div v-else class="window-bar -mx-2 -mt-2 mb-2 flex min-h-12 shrink-0 items-center border-b px-4 text-sm font-semibold">{{ t("workspaceSelect.label") }}</div>
      <p class="px-2 pb-2 text-xs text-muted-foreground">{{ t("workspacePage.subtitle", { repos: store.wsRepos.length, sessions: store.wsSessions.length }) }}</p>
      <button
        v-for="s in WORKSPACE_SECTIONS"
        :key="s.key"
        type="button"
        :aria-current="!isMobile && section === s.key ? 'page' : undefined"
        :class="cn('flex items-center rounded-md px-2.5 text-left text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground', isMobile ? 'min-h-12 border-b' : 'h-8', !isMobile && section === s.key && 'bg-accent text-foreground')"
        @click="go(s.key)"
      >
        <span class="min-w-0 flex-1 truncate">{{ sectionLabel(s.key) }}</span>
        <ChevronRight v-if="isMobile || s.key === 'team'" class="size-4 shrink-0 opacity-60" />
      </button>
    </nav>

    <div v-if="showSection" class="min-w-0 flex-1">
  <PageShell :back="isMobile ? () => store.showWorkspace() : false">
    <template #title>
      <Input v-if="section === 'overview'" v-model="name" class="-ml-2 h-8 min-w-0 max-w-md flex-1 border-transparent bg-transparent px-2 text-base font-semibold shadow-none dark:bg-transparent hover:border-input focus-visible:border-input" :aria-label="t('workspacePage.name')" :disabled="!store.isAdmin" @blur="rename" @keydown.enter="($event.target as HTMLInputElement).blur()" />
      <h2 v-else class="min-w-0 flex-1 truncate text-base font-semibold tracking-tight">{{ sectionLabel(section) }}</h2>
    </template>
    <FolderPicker v-if="picking" @pick="picked" @close="picking = false" />

      <!-- overview: the repositories and how sessions behave here; no session, no files -->
      <template v-if="section === 'overview'">
        <section class="flex flex-col gap-2" :aria-label="t('workspacePage.sections.repos')">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{{ t("workspacePage.sections.repos") }}</h3>
          <p v-if="!store.wsRepos.length" class="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{{ t("workspaceView.noRepos") }} <button type="button" class="underline" @click="go('repos')">{{ t("workspacePage.addRepo") }}</button></p>
          <div class="grid gap-3 md:grid-cols-2">
            <button v-for="r in store.wsRepos" :key="r.id" type="button" class="flex flex-col gap-1 rounded-lg border bg-card p-3 text-left hover:bg-accent/40" @click="go('repos')">
              <span class="flex items-center gap-2 font-medium"><FolderGit2 class="size-4 text-muted-foreground" />{{ r.name }}</span>
              <span class="flex justify-between gap-3 text-xs text-muted-foreground">{{ t("workspacePage.folder") }}<span class="truncate font-mono text-foreground" :title="r.path">{{ r.path }}</span></span>
              <span class="flex justify-between gap-3 text-xs text-muted-foreground">{{ t("workspacePage.sessionsOn") }}<span class="truncate text-foreground">{{ sessionsOn(r.id).map((x) => x.title).join(", ") || t("workspacePage.none") }}</span></span>
              <span class="flex justify-between gap-3 text-xs text-muted-foreground">{{ t("workspacePage.mainFolder") }}
                <span v-if="!store.repoFiles[r.id]" class="text-muted-foreground">…</span>
                <span v-else-if="uncommitted(r.id)" class="rounded-full bg-amber-500/15 px-2 text-amber-300">{{ t("workspacePage.uncommitted", { count: uncommitted(r.id) }, uncommitted(r.id)) }}</span>
                <span v-else class="rounded-full bg-emerald-500/15 px-2 text-emerald-300">{{ t("workspacePage.clean") }}</span>
              </span>
            </button>
          </div>
        </section>
        <section class="flex flex-col gap-2" :aria-label="t('workspacePage.behaviour')">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{{ t("workspacePage.behaviour") }}</h3>
          <div class="divide-y rounded-lg border bg-card">
            <button v-for="b in behaviour" :key="b.label" type="button" class="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent/40" @click="go(b.section)">
              <span class="text-muted-foreground">{{ b.label }}</span>
              <span class="ml-auto min-w-0 truncate text-right">{{ b.value }}</span>
              <ChevronRight class="size-4 shrink-0 opacity-50" />
            </button>
          </div>
        </section>
        <div v-if="ws.repoIds.length" class="rounded-lg border bg-card p-4 text-sm">
          {{ t("workspaceView.ready") }} <Button size="sm" class="ml-2" @click="(store.view = { kind: 'session' }), askNewSession()"><Plus class="size-4" /> {{ t("workspaceView.createSession") }}</Button>
        </div>
      </template>


      <section v-if="section === 'repos'" class="flex flex-col gap-3">
        <p v-if="!ws.repoIds.length" class="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          {{ t("workspaceView.noRepos") }}
        </p>
        <ul class="flex flex-col gap-2">
          <li v-for="r in store.wsRepos" :key="r.id" class="flex items-center gap-3 rounded-lg border bg-card p-3">
            <FolderGit2 class="size-5 shrink-0 text-muted-foreground" />
            <div class="min-w-0 flex-1">
              <div class="font-mono text-sm">{{ r.name }}</div>
              <div class="truncate font-mono text-xs text-muted-foreground" :title="r.path">{{ r.path }}</div>
            </div>
            <span class="text-xs text-muted-foreground">{{ t("workspaceView.sessionsCount", { count: sessionsOf(r.id) }, sessionsOf(r.id)) }}</span>
            <Button
              variant="ghost"
              size="icon"
              class="size-8"
              :disabled="sessionsOf(r.id) > 0 || !store.isAdmin"
              :title="!store.isAdmin ? t('workspaceView.adminOnly') : sessionsOf(r.id) ? t('workspaceView.usedBySession') : t('workspaceView.removeRepo')"
              @click="store.removeWorkspaceRepo(ws.id, r.id)"
            >
              <X class="size-4" />
            </Button>
          </li>
        </ul>

        <form v-if="store.isAdmin" class="flex gap-2" @submit.prevent="addPath">
          <Button type="button" size="sm" variant="outline" @click="picking = true"><FolderOpen class="size-4" /> {{ t("workspaceView.pickFolder") }}</Button>
          <Input v-model="path" :placeholder="t('workspaceView.pathPlaceholder')" class="font-mono text-xs" />
          <Button type="submit" size="sm" :disabled="!path.trim()"><Plus class="size-4" /> {{ t("workspaceView.add") }}</Button>
        </form>
        <p v-else class="text-xs text-muted-foreground">{{ t("workspaceView.adminsOnlyRepos") }}</p>

        <div v-if="store.isAdmin && available.length" class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {{ t("workspaceView.known") }}
          <button v-for="r in available" :key="r.id" type="button" class="rounded border px-2 py-0.5 font-mono hover:bg-accent" :title="r.path" @click="store.addWorkspaceRepo(ws.id, { repoId: r.id })">
            + {{ r.name }}
          </button>
        </div>

        <div v-if="store.wsRepos.length" class="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" :aria-pressed="browsing" @click="browsing = !browsing"><FolderSearch class="size-4" /> {{ t("workspacePage.browse") }}</Button>
          <Button v-if="store.isAdmin" size="sm" variant="outline" :title="t('explorer.changesTitle')" @click="store.showExternal(store.historyAgent)">{{ t("workspacePage.folderChanges") }}</Button>
        </div>
        <!-- the repositories' own folders, read-only: the tree and the file picked, in place -->
        <div v-if="browsing" role="region" :aria-label="t('workspacePage.browse')" class="grid h-[32rem] min-h-0 grid-cols-1 overflow-hidden rounded-lg border md:grid-cols-[16rem_1fr]">
          <div class="flex min-h-0 flex-col border-b bg-card/40 md:border-b-0 md:border-r"><SidebarRepos only="repos" :pick="pickFile" /></div>
          <div class="min-h-0 min-w-0">
            <FileTab v-if="browsed" :key="`${browsed.repoId}:${browsed.path}`" scope="repo" :owner="browsed.repoId" :path="browsed.path" :pick="pickFile" />
            <p v-else class="p-4 text-sm text-muted-foreground">{{ t("workspacePage.pickAFile") }}</p>
          </div>
        </div>
      </section>

      <section v-if="section === 'start' && modeDef" class="flex flex-col gap-2" :aria-label="t('workspaceView.sessionModeTitle')">
        <p class="text-xs text-muted-foreground">{{ t("workspaceView.sessionModeHelp") }}</p>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span>{{ t("workspaceView.sessionModeLabel") }}</span>
          <SelectMenu class="w-60 text-sm" :label="t('workspaceView.sessionModeLabel')" :model-value="modeInForce" :disabled="!store.isAdmin" :options="modeOptions.map((o) => ({ value: o.value, label: modeLabel(o.value), ...(isUnattendedMode(o.value) ? { hint: t('workspaceView.unattended') } : {}) }))" @update:model-value="setMode" />
          <span v-if="ownMode !== undefined" class="text-xs text-muted-foreground">{{ t("workspaceView.sessionModeOwn") }}</span>
          <span v-else-if="inheritedMode" class="text-xs text-muted-foreground">{{ t("workspaceView.sessionModeInherited", { origin: t(`settingsView.origin.${inheritedMode.from}`, { name: ws.name }) }) }}</span>
          <button v-if="ownMode !== undefined && store.isAdmin && inheritedMode" type="button" class="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" @click="store.setSetting('workspace', MODE_KEY, null)"><RotateCcw class="size-3" /> {{ t("workspaceView.sessionModeReset", { value: modeLabel(String(inheritedMode.value)) }) }}</button>
        </div>
        <p v-if="isUnattendedMode(modeInForce)" class="flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-300"><TriangleAlert class="mt-px size-3.5 shrink-0" />{{ t("workspaceView.unattendedWarning") }}</p>
        <ul class="grid gap-0.5 text-xs text-muted-foreground">
          <li v-for="o in modeOptions" :key="o.value" :class="o.value === modeInForce ? 'text-foreground' : ''">
            <span class="font-medium">{{ modeLabel(o.value) }}</span><span v-if="isUnattendedMode(o.value)" class="ml-1 rounded bg-amber-500/15 px-1 text-[0.625rem] uppercase tracking-wide text-amber-300">{{ t("workspaceView.unattended") }}</span> · {{ t(`sessionOptions.mode.${o.value}`) }}
          </li>
        </ul>
        <p v-if="!store.isAdmin" class="text-xs text-muted-foreground">{{ t("workspaceView.sessionModeAdminOnly") }}</p>
        <button v-else type="button" class="self-start text-xs text-primary hover:underline" @click="store.showSettings('application')">{{ t("workspaceView.sessionModeAll") }}</button>
      </section>

      <section v-if="section === 'preview'" class="flex flex-col gap-2" :aria-label="t('workspaceView.previewTitle')">
        <p class="text-xs text-muted-foreground">{{ t("workspaceView.previewHint") }}</p>
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <label v-for="e in allPreviewEntries" :key="e.key" class="flex items-center gap-1.5" :title="enabledKeys.length === 1 && enabledKeys.includes(e.key) ? t('workspaceView.previewLast') : undefined">
            <input type="checkbox" :checked="enabledKeys.includes(e.key)" :disabled="!store.isAdmin || (enabledKeys.length === 1 && enabledKeys.includes(e.key))" @change="togglePreview(e.key)" />
            {{ e.label }}
          </label>
        </div>
      </section>

      <section v-if="section === 'rules'" class="flex flex-col gap-2" :aria-label="t('workspaceView.rulesTitle')">
        <p class="text-xs text-muted-foreground">{{ t("workspaceView.rulesHelp") }}</p>
        <ul v-if="store.wsRules.length" class="divide-y rounded-lg border">
          <li v-for="r in store.wsRules" :key="r.id" class="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span :class="r.action === 'allow' ? 'text-emerald-400' : r.action === 'deny' ? 'text-red-400' : 'text-amber-300'">●</span>
            <span class="flex-1">{{ describeRule(r) }}</span>
            <span v-if="r.createdBy" class="text-xs text-muted-foreground">{{ store.userName(r.createdBy) }}</span>
            <Button v-if="store.isAdmin" size="sm" variant="ghost" :title="t('workspaceView.deleteRule')" @click="store.deleteRule(r.id)"><X class="size-4" /></Button>
          </li>
        </ul>
        <p v-else class="text-xs text-muted-foreground">{{ t("workspaceView.noRules") }}</p>
        <form v-if="store.isAdmin" class="flex flex-wrap items-center gap-2 text-sm" @submit.prevent="addRule">
          <SelectMenu :model-value="rule.action" class="text-sm" :label="t('workspaceView.actionLabel')" :options="(['allow', 'ask', 'deny'] as const).map((a) => ({ value: a, label: t(`workspaceView.${a}`) }))" @update:model-value="rule.action = $event as typeof rule.action" />
          <SelectMenu :model-value="rule.tool" class="text-sm" :label="t('workspaceView.toolLabel')" :options="['*', ...TOOL_KINDS].map((k) => ({ value: k, label: toolLabel(k as ToolKind) }))" @update:model-value="rule.tool = $event as typeof rule.tool" />
          <SelectMenu :model-value="rule.scope" class="text-sm" :label="t('workspaceView.scopeLabel')" :options="[{ value: 'worktree', label: t('workspaceView.scopeWorktree') }, { value: 'any', label: t('workspaceView.scopeAny') }]" @update:model-value="rule.scope = $event as typeof rule.scope" />
          <Button size="sm" type="submit"><Plus class="size-4" /> {{ t("workspaceView.add") }}</Button>
        </form>
      </section>

      <section v-if="section === 'recipes'" class="flex flex-col gap-2" :aria-label="t('workspaceView.recipesTitle')">
        <i18n-t keypath="workspaceView.recipesHelp" tag="p" class="text-xs text-muted-foreground"><template #placeholder><code>{{ PLACEHOLDER }}</code></template></i18n-t>
        <ul v-if="store.wsRecipes.length" class="divide-y rounded-lg border">
          <li v-for="r in store.wsRecipes" :key="r.id" class="flex items-start gap-2 px-3 py-1.5 text-sm">
            <div class="min-w-0 flex-1">
              <p><span class="font-medium">{{ r.name }}</span> <span v-if="r.description" class="text-xs text-muted-foreground">· {{ r.description }}</span></p>
              <p class="truncate text-xs text-muted-foreground">{{ [r.agent && agentLabel(r.agent), r.model, r.mode && t("workspaceView.recipeMode", { mode: r.mode }), r.taskTitle && t("workspaceView.recipeTask", { title: r.taskTitle }), recipeAsksInput(r) && t("workspaceView.recipeAsksInput")].filter(Boolean).join(" · ") }}<template v-if="r.prompt"> · « {{ r.prompt }} »</template></p>
            </div>
            <Button v-if="store.isAdmin" size="sm" variant="ghost" :title="t('workspaceView.deleteRecipe')" @click="store.deleteRecipe(r.id)"><X class="size-4" /></Button>
          </li>
        </ul>
        <p v-else class="text-xs text-muted-foreground">{{ t("workspaceView.noRecipes") }}</p>
        <form v-if="store.isAdmin" class="grid gap-2 text-sm" @submit.prevent="addRecipe">
          <div class="flex flex-wrap gap-2">
            <Input v-model="recipe.name" :placeholder="t('workspaceView.recipeName')" class="h-8 w-56" />
            <Input v-model="recipe.description" :placeholder="t('workspaceView.recipeDescription')" class="h-8 min-w-48 flex-1" />
          </div>
          <div class="flex flex-wrap gap-2">
            <AgentSelect v-model="recipe.agent" :agents="store.agents" :empty="t('workspaceView.defaultAgent')" class="w-44" />
            <Input v-model="recipe.model" :placeholder="t('workspaceView.recipeModel')" class="h-8 w-40 text-xs" />
            <Input v-model="recipe.mode" list="recipe-modes" :placeholder="t('workspaceView.recipeModeField')" class="h-8 w-40 text-xs" />
            <datalist id="recipe-modes"><option value="plan" /><option value="acceptEdits" /><option value="default" /></datalist>
            <Input v-model="recipe.taskTitle" :placeholder="t('workspaceView.recipeTaskField')" class="h-8 min-w-48 flex-1 text-xs" />
          </div>
          <textarea v-model="recipe.prompt" rows="2" class="rounded-md border bg-background px-3 py-2 text-xs" :placeholder="t('workspaceView.recipePrompt', { placeholder: PLACEHOLDER })" />
          <Button size="sm" type="submit" class="self-start" :disabled="!recipeOk"><Plus class="size-4" /> {{ t("workspaceView.addRecipe") }}</Button>
        </form>
      </section>

      <section v-if="section === 'checks'" class="flex flex-col gap-2" :aria-label="t('workspaceView.checksTitle')">
        <p class="text-xs text-muted-foreground">{{ t("workspaceView.checksHelp") }}</p>
        <ul v-if="store.wsChecks.length" class="divide-y rounded-lg border">
          <li v-for="c in store.wsChecks" :key="c.id" class="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span class="font-medium">{{ c.name }}</span>
            <code class="min-w-0 flex-1 truncate text-xs text-muted-foreground">{{ c.command }}</code>
            <Button v-if="store.isAdmin" size="sm" variant="ghost" :title="t('workspaceView.deleteCheck')" @click="store.deleteCheck(c.id)"><X class="size-4" /></Button>
          </li>
        </ul>
        <p v-else class="text-xs text-muted-foreground">{{ t("workspaceView.noChecks") }}</p>
        <form v-if="store.isAdmin" class="flex flex-wrap items-center gap-2 text-sm" @submit.prevent="addCheck">
          <Input v-model="check.name" :placeholder="t('workspaceView.checkName')" class="h-8 w-36" />
          <Input v-model="check.command" :placeholder="t('workspaceView.checkCommand')" class="h-8 min-w-48 flex-1 font-mono text-xs" />
          <Button size="sm" type="submit" :disabled="!check.name.trim() || !check.command.trim()"><Plus class="size-4" /> {{ t("workspaceView.add") }}</Button>
        </form>
      </section>

      <!-- the settings of a section, with the same rows as the Settings page -->
      <section v-if="sectionSettings.length" class="flex flex-col" :aria-label="t('workspacePage.settingsOf', { section: sectionLabel(section) })">
        <SettingRow v-for="d in sectionSettings" :key="d.key" :def="d" scope="workspace" />
        <p v-if="!store.isAdmin" class="pt-2 text-xs text-muted-foreground">{{ t("settingsView.adminOnly") }}</p>
      </section>
      <button v-if="section === 'messages'" type="button" class="self-start text-sm text-primary hover:underline" @click="openThread()">{{ t("workspacePage.seeThread") }}</button>

      <section v-if="section === 'overview' && store.isAdmin" class="flex items-center gap-2 border-t pt-4">
        <template v-if="!confirmDelete">
          <Button size="sm" variant="ghost" class="text-destructive" :disabled="usage > 0" :title="usage ? t('workspaceView.notEmpty') : ''" @click="confirmDelete = true">
            <Trash2 class="size-4" /> {{ t("workspaceView.deleteWorkspace") }}
          </Button>
        </template>
        <template v-else>
          <span class="text-sm">{{ t("workspaceView.deleteConfirm", { name: ws.name }) }}</span>
          <Button size="sm" variant="destructive" @click="(store.deleteWorkspace(ws.id), (confirmDelete = false))">{{ t("workspaceView.delete") }}</Button>
          <Button size="sm" variant="ghost" @click="confirmDelete = false">{{ t("common.cancel") }}</Button>
        </template>
      </section>
  </PageShell>
    </div>
  </div>
  <div v-else class="grid h-full place-items-center text-sm text-muted-foreground">{{ t("workspaceView.none") }}</div>
</template>
