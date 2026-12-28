<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useMaalem } from "@/stores/maalem";

/** Reaching this daemon from elsewhere, through the hosted service: a section of the settings of the whole installation (admins). */
const DEFAULT_URL = "https://maalem.dev";
const KEY = "maalem.relay.url";

const store = useMaalem();
const { t } = useI18n();
const link = computed(() => store.relayLink);
const attached = computed(() => link.value.state !== "off" && link.value.state !== "error");

// the custom address (empty = the public service), remembered in this browser
const custom = ref(localStorage.getItem(KEY) ?? "");
watch(custom, (v) => (v.trim() ? localStorage.setItem(KEY, v.trim()) : localStorage.removeItem(KEY)));
const target = computed(() => custom.value.trim() || DEFAULT_URL);
const valid = computed(() => /^https?:\/\/[^/\s]+/.test(target.value));
const status = computed(() => {
  const l = link.value;
  if (l.state === "online") return t("hosted.online", { host: new URL(l.url).host });
  if (l.state === "connecting") return t("hosted.connecting", { host: new URL(l.url).host });
  if (l.state === "pairing") return t("hosted.pairing");
  if (l.state === "error") return t("hosted.error", { message: l.message });
  return t("hosted.off");
});
const flip = () => (attached.value ? store.disconnectRelay() : valid.value && store.connectRelay(target.value));
</script>

<template>
  <PageSection :title="t('hosted.title')">
    <PageRow :label="t('hosted.toggle')" :hint="status" :details="t('hosted.details')" :warn="link.state === 'error'">
      <Switch :model-value="attached" :disabled="!attached && !valid" :aria-label="t('hosted.toggle')" @update:model-value="flip" />
    </PageRow>
    <PageRow v-if="link.state === 'pairing'" field :label="t('hosted.code', { code: link.code })" :hint="t('hosted.codeHint')">
      <Button as="a" size="sm" :href="link.verifyUrl" target="_blank" rel="noopener">{{ t("hosted.openLink") }}</Button>
    </PageRow>
    <PageRow field :label="t('hosted.address')" :hint="t(attached ? 'hosted.addressLocked' : 'hosted.addressHint')">
      <Input v-model="custom" type="url" class="w-full rounded-lg bg-background text-[0.8125rem] dark:bg-background" :placeholder="DEFAULT_URL" :aria-label="t('hosted.address')" :disabled="attached" />
    </PageRow>
  </PageSection>
</template>
