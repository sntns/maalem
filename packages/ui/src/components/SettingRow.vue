<script setup lang="ts">
import SelectMenu from "./SelectMenu.vue";
import { RotateCcw } from "@lucide/vue";
import { settingShownIn, type SettingDef, type SettingScope, type SettingValue, type SettingValues } from "@maalem/protocol";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Input } from "@/components/ui/input";
import { useMaalem } from "@/stores/maalem";

/** One setting at one scope: its label, description, value in force and editor. The Settings page and the Workspace page draw it. */
const props = defineProps<{ def: SettingDef; scope: SettingScope }>();
const store = useMaalem();
const { t, te } = useI18n();
const tr = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
const d = computed(() => props.def);
const label = computed(() => tr(`settingDefs.${d.value.key}.label`, d.value.label));
const description = computed(() => tr(`settingDefs.${d.value.key}.description`, d.value.description));
const optionOf = (o: { value: string; label: string }) => tr(`settingDefs.${d.value.key}.options.${o.value}`, o.label);

const wsValues = computed(() => (store.workspace ? store.settingsWs[store.workspace.id] : undefined));
const values = computed<SettingValues>(() => (props.scope === "user" ? store.settingsUser : props.scope === "application" ? store.settingsApp : wsValues.value ?? {}));
const canEdit = computed(() => (props.scope === "user" ? true : store.isAdmin) && (props.scope !== "workspace" || !!store.workspace));
/** Its own value at this scope, else what the lower scopes give. */
const shown = computed<SettingValue>(() => settingShownIn(d.value, props.scope, { application: store.settingsApp, user: store.settingsUser, workspace: wsValues.value }));
const modified = computed(() => values.value[d.value.key] !== undefined);
/** On the user tab: the workspace overrides it. */
const overridden = computed(() => props.scope === "user" && !!store.workspace && d.value.scopes.includes("workspace") && wsValues.value?.[d.value.key] !== undefined);

function commit(raw: unknown) {
  if (!canEdit.value) return;
  let v: SettingValue = raw as SettingValue;
  if (d.value.type === "number") {
    v = Number(raw);
    if (!Number.isFinite(v)) return;
  }
  if (v === d.value.default && values.value[d.value.key] === undefined) return;
  store.setSetting(props.scope, d.value.key, v);
}
const reset = () => store.setSetting(props.scope, d.value.key, null);
</script>

<template>
  <div class="flex flex-col items-stretch gap-2 border-b py-3 last:border-0 md:flex-row md:items-start md:gap-4">
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2">
        <span v-if="modified" class="size-1.5 shrink-0 rounded-full bg-primary" :title="t('settingsView.modifiedHere')" />
        <span class="font-medium">{{ label }}</span>
        <code class="text-[0.6875rem] text-muted-foreground">{{ def.key }}</code>
        <button v-if="modified && canEdit" type="button" class="ml-1 inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground hover:text-foreground" :title="t('settingsView.resetTitle')" @click="reset"><RotateCcw class="size-3" /> {{ t("settingsView.reset") }}</button>
      </div>
      <p class="mt-0.5 text-sm text-muted-foreground">{{ description }}</p>
      <p v-if="overridden" class="mt-0.5 text-xs text-amber-400">{{ t("settingsView.overridden", { name: store.workspace!.name }) }}</p>
    </div>
    <div class="w-56 shrink-0">
      <label v-if="def.type === 'boolean'" class="flex items-center justify-end gap-2 text-sm">
        <input type="checkbox" class="size-4 accent-primary" :checked="shown as boolean" :disabled="!canEdit" @change="commit(($event.target as HTMLInputElement).checked)" />
        {{ shown ? t("settingsView.yes") : t("settingsView.no") }}
      </label>
      <Input v-else-if="def.type === 'number'" type="number" class="h-8 text-sm" :min="def.min" :max="def.max" :step="def.step ?? 1" :model-value="shown as number" :disabled="!canEdit" @change="commit(($event.target as HTMLInputElement).value)" />
      <SelectMenu v-else-if="def.type === 'enum'" class="w-full text-sm" :model-value="String(shown)" :disabled="!canEdit" :options="(def.options ?? []).map((o) => ({ value: o.value, label: optionOf(o) }))" @update:model-value="commit($event)" />
      <Input v-else class="h-8 text-sm" :model-value="shown as string" :maxlength="def.maxLength" :disabled="!canEdit" @change="commit(($event.target as HTMLInputElement).value)" />
    </div>
  </div>
</template>
