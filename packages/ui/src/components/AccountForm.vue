<script setup lang="ts">
import { until } from "@vueuse/core";
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMaalem } from "@/stores/maalem";

/** One's own name and email: in the account menu, and on first launch (`hint`: what an agent's account suggests, kept only if saved). */
const props = defineProps<{ submit: string; hint?: { name?: string; email?: string } }>();
const emit = defineEmits<{ saved: [] }>();
const store = useMaalem();
const { t } = useI18n();
const name = ref(props.hint?.name ?? store.me?.name ?? "");
const email = ref(props.hint?.email ?? store.me?.email ?? "");
const busy = ref(false);
async function save() {
  const me = store.me;
  const want = { name: name.value.trim(), email: email.value.trim() };
  if (!me || !want.name || busy.value) return;
  const saved = () => store.me?.name === want.name && (store.me.email ?? "") === want.email;
  if (saved()) return emit("saved");
  busy.value = true;
  store.teamAction({ t: "user_update", id: me.id, name: want.name, email: want.email || null });
  // the daemon answers with the account as it is now; a refusal (a name already taken) is said by a toast
  const ok = await until(saved).toBe(true, { timeout: 4000 });
  busy.value = false;
  if (ok) emit("saved");
}
</script>

<template>
  <form class="flex flex-col gap-3" @submit.prevent="save">
    <label class="flex flex-col gap-1 text-xs text-muted-foreground">{{ t("account.name") }}<Input v-model="name" required maxlength="60" autocomplete="name" class="text-foreground" /></label>
    <label class="flex flex-col gap-1 text-xs text-muted-foreground">{{ t("account.email") }}<Input v-model="email" type="email" maxlength="200" autocomplete="email" :placeholder="t('account.optional')" class="text-foreground" /></label>
    <div class="flex items-center justify-end gap-2"><slot /><Button type="submit" size="sm" :disabled="busy || !name.trim()">{{ submit }}</Button></div>
  </form>
</template>
