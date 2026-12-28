<script setup lang="ts">
import { Copy, RotateCcw } from "@lucide/vue";
import { DEFAULT_AGENT, isUnattendedMode, settingShownIn, type SettingDef, type SettingScope, type SettingValue, type SettingValues } from "@maalem/protocol";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { toast } from "vue-sonner";
import AgentSelect from "./AgentSelect.vue";
import PageRow from "./PageRow.vue";
import RowMenu from "./RowMenu.vue";
import SelectMenu from "./SelectMenu.vue";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { copyText, openMenu, type MenuItem } from "@/lib/contextmenu";
import { inheritedBelow } from "@/lib/settingscope";
import { useSettingText } from "@/lib/settingtext";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** One setting at one scope, as a row: the Settings page and the Workspace page draw it. Its key, and the way back to the inherited value, are in its "⋯". */
const props = defineProps<{ def: SettingDef; scope: SettingScope; /** A link led here. */ found?: boolean }>();
const store = useMaalem();
const { t } = useI18n();
const text = useSettingText();
const d = computed(() => props.def);

const layers = computed(() => ({ application: store.settingsApp, user: store.settingsUser, workspace: store.workspace ? store.settingsWs[store.workspace.id] : undefined }));
const values = computed<SettingValues>(() => layers.value[props.scope] ?? {});
const canEdit = computed(() => (props.scope === "user" ? true : store.isAdmin) && (props.scope !== "workspace" || !!store.workspace));
/** Its own value at this scope, else what the lower scopes give. */
const shown = computed<SettingValue>(() => settingShownIn(d.value, props.scope, layers.value));
const modified = computed(() => values.value[d.value.key] !== undefined);
const inherited = computed(() => inheritedBelow(d.value, props.scope, layers.value));

const isAgent = computed(() => d.value.key === "sessions.defaultAgent");
const isMode = computed(() => d.value.key === "sessions.defaultMode");
/** A budget of 0 is no budget: the field says so. */
const isCost = computed(() => /^budget\..*\.cost$/.test(d.value.key));
const placeholder = computed(() => (isCost.value ? t("page.none") : d.value.key === "ui.codeFontFamily" ? "Geist Mono" : undefined));

/** The sentence under the label: for the mode, what the one in force does. */
const modeText = (m: string) => { const s = t(`sessionOptions.mode.${m}`); return `${s.charAt(0).toLowerCase()}${s.slice(1)}.`; };
const about = computed(() => (isMode.value ? `${text.value(d.value, shown.value)}${t("page.colon")} ${modeText(String(shown.value))}` : text.description(d.value)));
const warn = computed(() => isMode.value && isUnattendedMode(String(shown.value)));
/** Said only when it matters: the value is not set here and somebody set it, or the workspace has the last word. */
const origin = computed(() => {
  if (props.scope === "user" && d.value.scopes.includes("workspace") && layers.value.workspace?.[d.value.key] !== undefined) return t("settingsView.overridden", { name: store.workspace!.name });
  return !modified.value && inherited.value.from !== "default" ? t(`settingsView.origin.${inherited.value.from}`, { name: store.workspace?.name ?? "" }) : "";
});

const hint = computed(() => [about.value, origin.value].filter(Boolean).join(" "));

/** Drawn again when what was typed is refused: the field goes back to the value in force. */
const again = ref(0);
function commit(raw: unknown) {
  if (!canEdit.value) return;
  let v = raw as SettingValue;
  if (d.value.type === "number") {
    v = Number(raw);
    if (!Number.isFinite(v) || v < d.value.min || v > d.value.max) {
      toast.error(t("settingsView.outOfRange", { min: d.value.min, max: d.value.max }));
      return void again.value++;
    }
  }
  if (v !== shown.value) store.setSetting(props.scope, d.value.key, v);
}
const menu = computed<(MenuItem | false)[]>(() => [
  modified.value && canEdit.value && { label: t("settingsView.reset"), icon: RotateCcw, hint: text.value(d.value, inherited.value.value), action: () => store.setSetting(props.scope, d.value.key, null) },
  { label: t("settingsView.copyKey"), icon: Copy, hint: d.value.key, action: () => copyText(d.value.key) },
]);
const choices = computed(() => (d.value.type === "enum" ? d.value.options : []).map((o) => ({ value: o.value, label: text.option(d.value, o), ...(isMode.value && isUnattendedMode(o.value) ? { hint: t("workspaceView.unattended") } : {}) })));
const CONTROL = "w-full rounded-lg text-[0.8125rem]";
</script>

<template>
  <PageRow
    :data-place="def.key"
    :field="def.type !== 'boolean'"
    :warn="warn"
    :details="text.details(def)"
    :hint="hint"
    :class="cn('group/setting transition-shadow', found && 'rounded-xl ring-2 ring-sky-500/60')"
    @contextmenu="openMenu($event, menu)"
  >
    <template #label>
      <span class="min-w-0 truncate max-md:whitespace-normal" :title="def.key">{{ text.label(def) }}</span>
      <span v-if="modified" class="size-1.5 shrink-0 rounded-full bg-sky-500" role="img" :title="t('settingsView.modifiedHere')" :aria-label="t('settingsView.modifiedHere')" />
      <!-- beside the label, so that the controls stay on their line -->
      <RowMenu start :items="menu" class="-my-1.5 mr-0 size-6 opacity-0 focus-visible:opacity-100 aria-expanded:opacity-100 group-hover/setting:opacity-100 max-md:size-7 max-md:opacity-100" />
    </template>
    <template v-if="isMode" #details>
      {{ text.details(def) }}
      <span v-for="o in choices" :key="o.value" class="mt-1 block"><span class="font-medium text-foreground">{{ o.label }}</span>{{ t("page.colon") }} {{ modeText(o.value) }}</span>
    </template>
    <Switch v-if="def.type === 'boolean'" :model-value="shown as boolean" :disabled="!canEdit" :aria-label="text.label(def)" @update:model-value="commit($event)" />
    <AgentSelect v-else-if="isAgent" class="w-full [&>button]:rounded-lg [&>button]:text-[0.8125rem]" :title="text.label(def)" :model-value="String(shown || DEFAULT_AGENT)" :agents="store.agents" :disabled="!canEdit" @update:model-value="commit($event)" />
    <SelectMenu v-else-if="def.type === 'enum'" :class="CONTROL" :label="text.label(def)" :model-value="String(shown)" :disabled="!canEdit" :options="choices" @update:model-value="commit($event)" />
    <div v-else class="relative w-full">
      <Input
        :key="again"
        :type="def.type === 'number' ? 'number' : 'text'"
        :class="cn(CONTROL, 'bg-background dark:bg-background [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none', def.type === 'number' && def.unit && 'pr-8')"
        :min="def.type === 'number' ? def.min : undefined"
        :max="def.type === 'number' ? def.max : undefined"
        :step="def.type === 'number' ? (def.step ?? 1) : undefined"
        :maxlength="def.type === 'string' ? def.maxLength : undefined"
        :placeholder="placeholder"
        :aria-label="text.label(def)"
        :model-value="isCost && !shown ? '' : (shown as string | number)"
        :disabled="!canEdit"
        @change="commit(($event.target as HTMLInputElement).value)"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      />
      <span v-if="def.type === 'number' && def.unit" class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[0.8125rem] text-muted-foreground">{{ def.unit }}</span>
    </div>
  </PageRow>
</template>
