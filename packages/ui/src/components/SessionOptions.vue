<script setup lang="ts">
import { canUseMode, isUnattendedMode } from "@maalem/protocol";
import { Clock, Hand, ListChecks, Pencil, ShieldOff, Sparkles } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import ModelMenu from "./ModelMenu.vue";
import PopupSelect, { type PopupItem } from "./PopupSelect.vue";
import { choiceLabel, optionLabel, optionOf, withPending, type ConfigOption } from "@/lib/sessionmeta";
import { useMaalem } from "@/stores/maalem";

/**
 * `left`: model, effort and the other settings. `right`: the permission mode. Without `options` they are the selected session's; with them
 * (a session not started yet) a choice is emitted as `set`.
 */
const props = defineProps<{ part: "left" | "right"; options?: ConfigOption[] }>();
const emit = defineEmits<{ set: [id: string, value: string | boolean] }>();
const store = useMaalem();
const { t } = useI18n();
const mode = computed(() => optionOf({ ...store.meta, options: props.options ?? withPending(store.meta.options, store.selected?.pendingConfig) }, "mode"));
const waiting = computed(() => !props.options && !!mode.value && mode.value.id in (store.selected?.pendingConfig ?? {}));
const setConfig = (id: string, value: string | boolean) => (props.options ? emit("set", id, value) : store.setConfig(id, value));

const MODE_ICONS: Record<string, typeof Hand> = { default: Hand, acceptEdits: Pencil, plan: ListChecks, auto: Sparkles, bypassPermissions: ShieldOff };
// "stop asking" modes are for admins: the daemon refuses them to anyone else
const modeItems = computed<PopupItem[]>(() =>
  (mode.value?.options ?? [])
    .filter((c) => canUseMode(c.value, store.isAdmin))
    .map((c) => ({ value: c.value, label: choiceLabel("mode", c), description: c.value in MODE_ICONS ? t(`sessionOptions.mode.${c.value}`) : c.description, icon: MODE_ICONS[c.value] ?? Hand })),
);
const risky = computed(() => isUnattendedMode(mode.value?.currentValue));
/** Maj+Tab in the composer: next permission mode. */
defineExpose({
  cycleMode() {
    const m = mode.value;
    if (!m || !modeItems.value.length) return;
    const i = modeItems.value.findIndex((x) => x.value === String(m.currentValue));
    setConfig(m.id, modeItems.value[(i + 1) % modeItems.value.length]!.value);
  },
});
</script>

<template>
  <ModelMenu v-if="props.part === 'left'" :options="props.options" @set="(id, v) => emit('set', id, v)" />
  <Clock v-if="props.part === 'right' && waiting" class="size-3 shrink-0 text-muted-foreground" :aria-label="t('sessionOptions.nextTurn')" />
  <PopupSelect
    v-if="props.part === 'right' && mode"
    :model-value="String(mode.currentValue)"
    :items="modeItems"
    :title="waiting ? t('sessionOptions.nextTurn') : optionLabel(mode)"
    :hint="t('sessionOptions.cycleHint')"
    align="right"
    :class="risky ? 'text-amber-300' : 'text-muted-foreground'"
    @update:model-value="setConfig(mode.id, $event)"
  />
</template>
