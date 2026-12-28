<script setup lang="ts">
import SettingRow from "./SettingRow.vue";
import PageShell from "./PageShell.vue";
import { Search } from "@lucide/vue";
import { resolveSetting, type SettingDef, type SettingScope, type SettingValue } from "@maalem/protocol";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Input } from "@/components/ui/input";
import { editScopeFor, settingsElsewhere } from "@/lib/settingscope";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** Settings, VS Code style: one list, three scopes (user, workspace, application), search, reset. */
const store = useMaalem();
const { t, te } = useI18n();
const scope = ref<SettingScope>("user");
/** Another page can open a given tab (`showSettings(scope)`). */
watch(() => (store.view.kind === "settings" ? store.view.scope : undefined), (s) => s && (scope.value = s), { immediate: true });
const query = ref("");

const TABS: SettingScope[] = ["user", "workspace", "application"];

/** The registry carries French text as its default; messages `settingDefs.<key>.*` and `settingCategories.<slug>` translate it. */
const CATEGORY_SLUG: Record<string, string> = { Apparence: "appearance", Sessions: "sessions", Revue: "review", Coordination: "coordination", "Vérifications": "checks", Budgets: "budgets", "Sécurité": "security", "Mises à jour": "updates", "Aperçu": "preview" };
const tr = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
const labelOf = (d: SettingDef) => tr(`settingDefs.${d.key}.label`, d.label);
const descriptionOf = (d: SettingDef) => tr(`settingDefs.${d.key}.description`, d.description);
const optionOf = (d: SettingDef, o: { value: string; label: string }) => tr(`settingDefs.${d.key}.options.${o.value}`, o.label);
const categoryOf = (c: string) => (CATEGORY_SLUG[c] ? tr(`settingCategories.${CATEGORY_SLUG[c]}`, c) : c);

const canEdit = computed(() => (scope.value === "user" ? true : store.isAdmin) && (scope.value !== "workspace" || !!store.workspace));
const defs = computed(() => store.settingSchema.filter((d) => d.scopes.includes(scope.value)));
const matches = (d: SettingDef) => {
  const q = query.value.trim().toLowerCase();
  return !q || `${labelOf(d)} ${d.key} ${descriptionOf(d)} ${categoryOf(d.category)}`.toLowerCase().includes(q);
};
const shown = computed(() => defs.value.filter(matches));
/** Settings this tab cannot change: shown read-only, with their value in force and a way to the tab that can. */
const elsewhere = computed(() => settingsElsewhere(store.settingSchema, scope.value).filter(matches));
const layers = computed(() => ({ application: store.settingsApp, user: store.settingsUser, workspace: store.workspace ? store.settingsWs[store.workspace.id] : undefined }));
const effective = (d: SettingDef) => resolveSetting(d, layers.value);
function valueText(d: SettingDef, v: SettingValue): string {
  if (d.type === "boolean") return v ? t("settingsView.yes") : t("settingsView.no");
  if (d.type === "enum") {
    const o = d.options.find((x) => x.value === v);
    return o ? optionOf(d, o) : String(v);
  }
  return v === "" ? "—" : String(v);
}
const originText = (d: SettingDef) => {
  const from = effective(d).from;
  return t(`settingsView.origin.${from}`, { name: store.workspace?.name ?? "" });
};
const target = (d: SettingDef) => editScopeFor(d, scope.value, !!store.workspace);
const canEditIn = (s: SettingScope) => s === "user" || store.isAdmin;
const categories = computed(() => [...new Set(shown.value.map((d) => d.category))].map((c) => ({ name: c, items: shown.value.filter((d) => d.category === c) })));

</script>

<template>
  <PageShell :title="t('settingsView.title')">
    <template #actions>
      <div class="relative w-56">
        <Search class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input v-model="query" class="h-8 pl-7 text-sm" :placeholder="t('settingsView.search')" />
      </div>
    </template>
      <div class="-mb-3 flex flex-wrap items-center gap-2 border-b">
        <button v-for="id in TABS" :key="id" type="button" :class="cn('-mb-px border-b-2 px-3 py-1.5 text-sm', scope === id ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')" @click="scope = id">
          {{ t(`settingsView.tabs.${id}.label`) }}<span v-if="id === 'workspace' && store.workspace" class="ml-1 text-xs text-muted-foreground">· {{ store.workspace.name }}</span>
        </button>
      </div>
      <p class="-mt-3 text-xs text-muted-foreground">{{ t(`settingsView.tabs.${scope}.hint`) }}</p>
      <p v-if="scope === 'workspace' && !store.workspace" class="rounded border border-dashed p-3 text-xs text-muted-foreground">{{ t("settingsView.openWorkspace") }}</p>
      <p v-else-if="!canEdit" class="rounded border border-dashed p-3 text-xs text-muted-foreground">{{ t("settingsView.adminOnly") }}</p>

      <p v-if="!shown.length && !(query && elsewhere.length)" class="text-sm text-muted-foreground">{{ t(query && !elsewhere.length ? "settingsView.noneMatch" : "settingsView.noneAtLevel") }}</p>
      <section v-for="c in categories" :key="c.name" class="flex flex-col">
        <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{{ categoryOf(c.name) }}</h3>
        <SettingRow v-for="d in c.items" :key="d.key" :def="d" :scope="scope" />
      </section>

      <section v-if="elsewhere.length" class="flex flex-col" :aria-label="t('settingsView.elsewhereTitle')">
        <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{{ t("settingsView.elsewhereTitle") }}</h3>
        <p class="text-xs text-muted-foreground">{{ t("settingsView.elsewhereHint") }}</p>
        <div v-for="d in elsewhere" :key="d.key" class="flex flex-col items-stretch gap-1 border-b py-2.5 last:border-0 md:flex-row md:items-center md:gap-4">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2">
              <span class="text-sm font-medium">{{ labelOf(d) }}</span>
              <span class="text-[0.6875rem] text-muted-foreground">{{ categoryOf(d.category) }}</span>
            </div>
            <p class="text-xs text-muted-foreground"><span class="text-foreground">{{ valueText(d, effective(d).value) }}</span> · {{ originText(d) }}</p>
          </div>
          <button type="button" class="shrink-0 self-start text-xs text-primary hover:underline md:self-center" @click="scope = target(d)">
            {{ t(canEditIn(target(d)) ? "settingsView.changeIn" : "settingsView.seeIn", { tab: t(`settingsView.tabs.${target(d)}.label`) }) }}
          </button>
        </div>
      </section>
  </PageShell>
</template>
