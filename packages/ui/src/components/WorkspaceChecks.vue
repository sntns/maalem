<script setup lang="ts">
import { X } from "@lucide/vue";
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import PageField from "./PageField.vue";
import PageForm from "./PageForm.vue";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import SettingRow from "./SettingRow.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { settingsOfSection } from "@/lib/workspacepage";
import { useMaalem } from "@/stores/maalem";

/** The Workspace page's third tab: the commands that check a session's work, when they run, and what the work may cost. */
defineProps<{ found?: string }>();
const { t } = useI18n();
const store = useMaalem();
const adding = ref(false);
const check = ref({ name: "", command: "" });
function addCheck() {
  store.addCheck(check.value.name.trim(), check.value.command.trim());
  check.value = { name: "", command: "" };
  adding.value = false;
}
</script>

<template>
  <PageSection :title="t('workspacePage.sections.checks')" :empty="store.wsChecks.length || adding ? undefined : t('workspaceView.noChecks')" :hint="t('workspaceView.checksHelp')" :details="t('workspaceView.checksMore')">
    <template v-if="store.isAdmin" #action><Button size="sm" variant="outline" :aria-expanded="adding" @click="adding = !adding">{{ t("workspaceView.addCheck") }}</Button></template>
    <template v-if="adding" #form>
      <PageForm :submit="t('workspaceView.add')" :disabled="!check.name.trim() || !check.command.trim()" @submit="addCheck" @cancel="adding = false">
        <PageField :label="t('workspaceView.checkName')"><Input v-model="check.name" placeholder="tests" class="bg-background text-[0.8125rem] dark:bg-background" /></PageField>
        <PageField :label="t('workspaceView.checkCommand')"><Input v-model="check.command" placeholder="bun test" class="bg-background font-mono text-xs dark:bg-background" /></PageField>
      </PageForm>
    </template>
    <PageRow v-for="c in store.wsChecks" :key="c.id" :label="c.name" :menu="store.isAdmin ? [{ label: t('workspaceView.deleteCheck'), icon: X, danger: true, action: () => store.deleteCheck(c.id) }] : undefined">
      <template #hint><code class="block truncate font-mono text-xs" :title="c.command">{{ c.command }}</code></template>
    </PageRow>
  </PageSection>

  <PageSection :title="t('workspacePage.sections.when')" place="when">
    <SettingRow v-for="d in settingsOfSection('when', store.settingSchema)" :key="d.key" :def="d" scope="workspace" :found="found === d.key" />
  </PageSection>

  <PageSection :title="t('workspacePage.sections.budgets')" place="budgets">
    <template #action><Button size="sm" variant="ghost" class="text-muted-foreground" @click="store.showUsage()">{{ t("workspacePage.seeUsage") }}</Button></template>
    <SettingRow v-for="d in settingsOfSection('budgets', store.settingSchema)" :key="d.key" :def="d" scope="workspace" :found="found === d.key" />
  </PageSection>
</template>
