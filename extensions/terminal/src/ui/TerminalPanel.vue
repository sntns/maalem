<script setup lang="ts">
import { RotateCw } from "@lucide/vue";
import { onActivated, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { UiApi } from "@maalem/ext-api";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { fromBase64, openTerminal } from "@/lib/xterm";

/** A shell in the session's worktree (daemon half: ../daemon.ts). One terminal per session, kept by the daemon while the page is away. */
const props = defineProps<{ api: UiApi }>();
const { t } = useI18n();
const api = props.api;
const host = ref<HTMLElement>();
const exited = ref<number | null>(null);
let screen: ReturnType<typeof openTerminal> | undefined;
let current = "";

/** One stable id per session, remembered by the tab so that a reload finds its terminal again. */
function idFor(session: string): string {
  const key = `maalem.term.${session}`;
  let id = sessionStorage.getItem(key);
  if (!id) sessionStorage.setItem(key, (id = crypto.randomUUID()));
  return id;
}
function open() {
  const session = api.selectedSessionId();
  if (!session || !screen) return;
  const { term } = screen;
  current = idFor(session);
  exited.value = null;
  term.reset();
  screen.refit();
  api.send("open", { id: current, session, cols: term.cols, rows: term.rows });
}
function relaunch() {
  const session = api.selectedSessionId();
  if (session) sessionStorage.removeItem(`maalem.term.${session}`);
  open();
}

const unsub = [
  api.on("data", (d) => {
    const m = d as { id: string; data: string };
    if (m.id === current) screen?.term.write(fromBase64(m.data));
  }),
  api.on("exit", (d) => {
    const m = d as { id: string; code: number };
    if (m.id === current) exited.value = m.code ?? 0;
  }),
];

onMounted(() => {
  screen = openTerminal(host.value!);
  const { term } = screen;
  term.onData((data) => current && api.send("input", { id: current, data }));
  term.onResize(({ cols, rows }) => current && api.send("resize", { id: current, cols, rows }));
  open();
  term.focus();
});
onActivated(() => {
  screen?.refit();
  screen?.term.focus();
});
watch(() => api.selectedSessionId(), open);
onBeforeUnmount(() => {
  unsub.forEach((u) => u());
  screen?.dispose();
});
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-background">
    <p v-if="!api.selectedSessionId()" class="p-4 text-sm text-muted-foreground">{{ t("terminalPanel.noSession") }}</p>
    <div v-show="api.selectedSessionId()" ref="host" class="min-h-0 flex-1 overflow-hidden p-2" />
    <div v-if="exited !== null" class="flex items-center gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground">
      {{ t("terminalPanel.ended", { code: exited }) }}
      <Button size="sm" variant="outline" class="ml-auto h-7" @click="relaunch"><RotateCw class="size-3.5" /> {{ t("terminalPanel.relaunch") }}</Button>
    </div>
  </div>
</template>
