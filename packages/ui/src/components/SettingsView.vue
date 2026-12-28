<script setup lang="ts">
import { ChevronRight, Search } from "@lucide/vue";
import { resolveSetting, type SettingDef } from "@maalem/protocol";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import PageShell from "./PageShell.vue";
import PageTabs from "./PageTabs.vue";
import RemoteAccess from "./RemoteAccess.vue";
import SettingRow from "./SettingRow.vue";
import { Input } from "@/components/ui/input";
import { foundIn, groupsOf, SETTINGS_TABS, type SettingsTab } from "@/lib/settingspage";
import { useSettingText } from "@/lib/settingtext";
import { useMaalem } from "@/stores/maalem";

/** The settings of the person and of the whole installation. A workspace's own are on its page: a search finds them too, and leads there. */
const store = useMaalem();
const { t } = useI18n();
const text = useSettingText();
const tab = ref<SettingsTab>("user");
/** Another page can open a given tab (`showSettings(scope)`). */
watch(() => (store.view.kind === "settings" ? store.view.scope : undefined), (s) => (s === "user" || s === "application") && (tab.value = s), { immediate: true });
const tabs = computed(() => SETTINGS_TABS.map((key) => ({ key, label: t(`settingsView.tabs.${key}.label`) })));
const groups = computed(() => groupsOf(tab.value, store.settingSchema));

const query = ref("");
const q = computed(() => query.value.trim().toLowerCase());
const matches = (d: SettingDef) => text.words(d).includes(q.value);
const results = computed(() => SETTINGS_TABS.map((key) => ({ key, items: foundIn(key, store.settingSchema, matches) })).filter((r) => r.items.length));
const inWorkspace = computed(() => foundIn("workspace", store.settingSchema, matches));
/** Not a setting of the registry, but looked for as one; pointless on a page that came through that very service. */
const remote = computed(() => store.isAdmin && !store.relay && (q.value ? ["title", "toggle", "details"].some((k) => t(`hosted.${k}`).toLowerCase().includes(q.value)) : tab.value === "application"));
const inForce = (d: SettingDef) => text.value(d, resolveSetting(d, { application: store.settingsApp, user: store.settingsUser, workspace: store.workspace ? store.settingsWs[store.workspace.id] : undefined }).value);
</script>

<template>
  <PageShell :title="t('settingsView.title')" :context="q ? undefined : t(`settingsView.tabs.${tab}.hint`)">
    <template #actions>
      <div class="relative w-56 max-md:w-full">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input v-model="query" type="search" class="pl-8 text-[0.8125rem] [&::-webkit-search-cancel-button]:appearance-none" :placeholder="t('settingsView.search')" :aria-label="t('settingsView.search')" @keydown.esc="query = ''" />
      </div>
    </template>
    <template v-if="!q" #tabs><PageTabs v-model="tab" :tabs="tabs" :label="t('settingsView.title')" /></template>

    <template v-if="q">
      <PageSection v-for="r in results" :key="r.key" :title="t(`settingsView.tabs.${r.key}.label`)">
        <SettingRow v-for="d in r.items" :key="d.key" :def="d" :scope="r.key" />
      </PageSection>
      <RemoteAccess v-if="remote" />
      <!-- a workspace's settings are changed on its page only: here is their value, and the way there -->
      <PageSection v-if="inWorkspace.length" :title="store.workspace ? t('settingsView.ofWorkspace', { name: store.workspace.name }) : t('settingsView.ofAWorkspace')" :hint="store.workspace ? undefined : t('settingsView.openWorkspace')">
        <component :is="store.workspace ? 'button' : 'div'" v-for="d in inWorkspace" :key="d.key" :type="store.workspace ? 'button' : undefined" class="block w-full text-left first:rounded-t-xl last:rounded-b-xl enabled:hover:bg-accent/50" @click="store.workspace && store.showWorkspace(d.key)">
          <PageRow :label="text.label(d)"><template #hint>{{ text.description(d) }}</template><span class="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">{{ store.workspace ? inForce(d) : "" }}<ChevronRight v-if="store.workspace" class="size-4 opacity-60" /></span></PageRow>
        </component>
      </PageSection>
      <p v-if="!results.length && !inWorkspace.length && !remote" class="mt-8 text-sm text-muted-foreground">{{ t("settingsView.noneMatch") }}</p>
    </template>
    <template v-else>
      <PageSection v-for="g in groups" :key="g.key" :title="t(`settingsView.groups.${g.key}`)">
        <SettingRow v-for="d in g.items" :key="d.key" :def="d" :scope="tab" />
      </PageSection>
      <RemoteAccess v-if="remote" />
      <p v-if="tab === 'application' && !store.isAdmin" class="mt-6 text-[0.78125rem] text-muted-foreground">{{ t("settingsView.adminOnly") }}</p>
    </template>
  </PageShell>
</template>
