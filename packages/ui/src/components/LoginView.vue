<script setup lang="ts">
import { ref } from "vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMaalem } from "@/stores/maalem";
import { useI18n } from "vue-i18n";

const store = useMaalem();
const { t } = useI18n();
const token = ref("");
const busy = ref(false);
async function submit() {
  if (!token.value.trim()) return;
  busy.value = true;
  await store.login(token.value.trim());
  busy.value = false;
}
</script>

<template>
  <div class="grid h-full place-items-center overflow-y-auto p-6">
    <form class="flex w-full max-w-sm flex-col gap-4" @submit.prevent="submit">
      <h1 class="text-[1.3125rem] font-semibold tracking-tight">{{ t("login.title") }}</h1>
      <label class="flex flex-col gap-1.5 text-sm">{{ t("login.token") }}
        <Input v-model="token" type="password" autocomplete="off" placeholder="mlm_…" class="font-mono text-xs" autofocus />
      </label>
      <p v-if="store.loginError" class="text-sm text-red-400" role="alert">{{ store.loginError }}</p>
      <i18n-t v-else keypath="login.intro" tag="p" class="text-[0.8125rem] leading-normal text-muted-foreground"><template #file><code>owner.token</code></template></i18n-t>
      <Button type="submit" :disabled="busy || !token.trim()">{{ t("login.submit") }}</Button>
    </form>
  </div>
</template>
