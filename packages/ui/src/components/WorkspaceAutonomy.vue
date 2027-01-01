<script setup lang="ts">
import { X } from "@lucide/vue";
import { isUnattendedMode, TOOL_KINDS, type RuleAction, type RuleScope, type ToolKind } from "@maalem/protocol";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import PageField from "./PageField.vue";
import PageForm from "./PageForm.vue";
import PageNotice from "./PageNotice.vue";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import SelectMenu from "./SelectMenu.vue";
import SettingRow from "./SettingRow.vue";
import { Button } from "@/components/ui/button";
import { toolLabel } from "@/lib/protocolText";
import { openThread } from "@/lib/thread";
import { settingsOfSection } from "@/lib/workspacepage";
import { useMaalem } from "@/stores/maalem";

/** The Workspace page's second tab: what the agents do without a person, and the rules that answer in one's place. */
defineProps<{ found?: string }>();
const { t } = useI18n();
const store = useMaalem();
const mode = computed(() => String(store.setting("sessions.defaultMode") ?? "default"));

const adding = ref(false);
const rule = ref<{ tool: ToolKind | "*"; scope: RuleScope; action: RuleAction }>({ tool: "read", scope: "worktree", action: "allow" });
function addRule() {
  store.addRule({ ...rule.value });
  adding.value = false;
}
const DOT: Record<RuleAction, string> = { allow: "bg-emerald-500", ask: "bg-amber-500", deny: "bg-red-500" };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const about = (r: (typeof store.wsRules)[number]) => `${capital(toolLabel(r.tool))}, ${t(r.scope === "worktree" ? "workspaceView.scopeWorktree" : "workspaceView.scopeAny")}`;
const FIELD = "w-full rounded-lg text-[0.8125rem]";
</script>

<template>
  <PageNotice v-if="isUnattendedMode(mode)">
    <span class="font-semibold">{{ t("workspaceView.unattendedTitle", { mode: t(`settingDefs.sessions.defaultMode.options.${mode}`) }) }}</span> {{ t("workspaceView.unattendedWarning") }}
    <button type="button" class="underline underline-offset-2" @click="store.showWorkspace('sessions.defaultMode')">{{ t("workspaceView.changeMode") }}</button>
  </PageNotice>

  <PageSection :title="t('workspacePage.sections.messages')" place="messages">
    <template #action><Button size="sm" variant="ghost" class="text-muted-foreground" @click="openThread()">{{ t("workspacePage.seeThread") }}</Button></template>
    <SettingRow v-for="d in settingsOfSection('messages', store.settingSchema)" :key="d.key" :def="d" scope="workspace" :found="found === d.key" />
  </PageSection>

  <PageSection :title="t('workspacePage.sections.rules')" place="rules" :empty="store.wsRules.length || adding ? undefined : t('workspaceView.noRules')" :hint="store.wsRules.length || adding ? t('workspaceView.rulesHelp') : undefined" :details="t('workspaceView.rulesMore')">
    <template v-if="store.isAdmin" #action><Button size="sm" variant="outline" :aria-expanded="adding" @click="adding = !adding">{{ t("workspaceView.addRule") }}</Button></template>
    <template v-if="adding" #form>
      <PageForm :submit="t('workspaceView.add')" @submit="addRule" @cancel="adding = false">
        <PageField :label="t('workspaceView.actionLabel')" wide><SelectMenu :model-value="rule.action" :class="FIELD" :label="t('workspaceView.actionLabel')" :options="(['allow', 'ask', 'deny'] as const).map((a) => ({ value: a, label: t(`workspaceView.${a}`) }))" @update:model-value="rule.action = $event as RuleAction" /></PageField>
        <PageField :label="t('workspaceView.toolLabel')"><SelectMenu :model-value="rule.tool" :class="FIELD" :label="t('workspaceView.toolLabel')" :options="['*', ...TOOL_KINDS].map((k) => ({ value: k, label: capital(toolLabel(k as ToolKind)) }))" @update:model-value="rule.tool = $event as typeof rule.tool" /></PageField>
        <PageField :label="t('workspaceView.scopeLabel')"><SelectMenu :model-value="rule.scope" :class="FIELD" :label="t('workspaceView.scopeLabel')" :options="[{ value: 'worktree', label: capital(t('workspaceView.scopeWorktree')) }, { value: 'any', label: capital(t('workspaceView.scopeAny')) }]" @update:model-value="rule.scope = $event as RuleScope" /></PageField>
      </PageForm>
    </template>
    <PageRow v-for="r in store.wsRules" :key="r.id" :hint="`${about(r)}${r.createdBy ? ` · ${store.userName(r.createdBy)}` : ''}`" :menu="store.isAdmin ? [{ label: t('workspaceView.deleteRule'), icon: X, danger: true, action: () => store.deleteRule(r.id) }] : undefined">
      <template #label><span :class="['size-1.5 shrink-0 rounded-full', DOT[r.action]]" /><span class="truncate">{{ t(`workspaceView.${r.action}`) }}</span></template>
    </PageRow>
  </PageSection>
</template>
