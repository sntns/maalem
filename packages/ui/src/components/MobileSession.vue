<script setup lang="ts">
import CiIcon from "./CiIcon.vue";
import { ChevronDown, ChevronLeft, Ellipsis, ShieldCheck } from "@lucide/vue";
import { computed, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import RenameField from "./RenameField.vue";
import SessionLinks from "./SessionLinks.vue";
import SessionMessages from "./SessionMessages.vue";
import StateBadge from "./StateBadge.vue";
import SessionPanel from "./SessionPanel.vue";
import TabContent from "./TabContent.vue";
import { openMenu, openMenuUnder } from "@/lib/contextmenu";
import { sessionMenu } from "@/lib/sessionmenu";
import FileIcon from "@/components/FileIcon.vue";
import { activePanel } from "@/lib/activity";
import { stateTone } from "@/lib/attention";
import { mobileDetail } from "@/lib/mobile";
import { isShown, moreViews, openView, rowViews, transcriptView, type SessionView } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * One session full screen on a phone: a header with a back arrow, then the Transcript and the row of tabs of a desktop as chips, one at a
 * time (Files is the session's explorer, which is a list page here), then the open files.
 */
const store = useMaalem();
const { t } = useI18n();
const editor = useEditor();
// one thing at a time: the pane's tab when it is open, the Transcript otherwise
const files = computed(() => editor.view.tabs.flatMap((t) => (t.kind === "file" ? [{ id: t.id, active: editor.shownTab?.id === t.id, path: t.path }] : [])));
const fileName = (p: string) => p.split("/").pop() ?? p;
/** The row of tabs of a desktop, in its order, after the Transcript. A view opened from "More" has its chip while it is shown. */
const chips = computed(() => [transcriptView.value, ...rowViews.value, ...moreViews.value.filter(isShown)]);
const others = computed(() => moreViews.value.filter((v) => !isShown(v)));
// the files are a list page here: a file that is open has its own chip
const showing = (v: SessionView) => v.panel !== "files" && isShown(v);
const go = (v: SessionView) => (v.panel === "files" ? openFiles() : openView(v));
const more = (e: MouseEvent) => openMenuUnder(e, others.value.map((v) => ({ label: v.label, icon: v.icon, action: () => openView(v) })), true);
function openFiles() {
  activePanel.value = "explorer";
  mobileDetail.value = false;
}
// the row scrolls sideways: the chip of what is shown is brought into it, wherever it was opened from
const strip = ref<HTMLElement>();
const reveal = () => strip.value?.querySelector("[aria-selected=true]")?.scrollIntoView({ inline: "center", block: "nearest" });
onMounted(reveal);
watch(() => `${editor.shownTab?.id} ${chips.value.find(isShown)?.key}`, reveal, { flush: "post" });
const chip = (on: boolean) => cn("flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs", on ? "bg-accent text-foreground" : "text-muted-foreground");
// back to the list: the next session opened starts on its Transcript
const back = () => {
  mobileDetail.value = false;
  editor.closePane();
};
function actions(e: MouseEvent) {
  if (store.selected) openMenu(e, sessionMenu(store.selected, { where: "page", resume: true }));
}
/** The desktop says it on hover; a phone has no hover, so a tap on the shield says what the agent can reach. */
function confinement(e: MouseEvent) {
  const c = store.meta.confinement;
  if (!c) return;
  openMenu(e, [{ label: t("app.confinedTitle", { writable: c.writable?.join(", ") ?? "", denyRead: c.denyRead?.join(", ") ?? "" }), disabled: true, action: () => {} }]);
}
</script>

<template>
  <main class="flex h-full min-h-0 flex-col">
    <header class="flex shrink-0 items-center gap-1 border-b px-1 py-1">
      <button type="button" class="grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground active:bg-accent" :aria-label="t('session.backToList')" @click="back"><ChevronLeft class="size-6" /></button>
      <RenameField v-if="store.selected && store.renaming === store.selected.id" :key="store.selected.id" />
      <span v-else class="min-w-0 flex-1 truncate text-sm font-medium">{{ store.selected?.title ?? t("newSession.newSession") }}</span>
      <!-- the Transcript shows what the agent is at: said here only over another view -->
      <StateBadge v-if="store.selected && editor.shownTab && stateTone(store.selected) !== 'idle'" :session="store.selected" class="shrink-0" />
      <button v-if="store.meta.confinement?.mode === 'files'" type="button" class="grid size-8 shrink-0 place-items-center rounded-md text-emerald-500 active:bg-accent" :aria-label="t('app.confined')" @click="confinement"><ShieldCheck class="size-4" /></button>
      <button type="button" class="grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground active:bg-accent" :aria-label="t('common.more')" @click="actions"><Ellipsis class="size-5" /></button>
    </header>
    <div ref="strip" class="flex shrink-0 gap-1 overflow-x-auto border-b px-2 py-1.5" role="tablist">
      <button v-for="v in chips" :key="v.key" type="button" role="tab" :aria-selected="showing(v)" :class="chip(showing(v))" @click="go(v)"><component :is="v.icon" class="size-3.5" />{{ v.label }}<span v-if="v.state" :title="v.state.title" class="flex items-center gap-1 font-semibold tabular-nums">{{ v.state.text }}<CiIcon v-if="v.state.mark" :state="v.state.mark" class="size-3.5" /></span></button>
      <button v-if="others.length" type="button" :class="chip(false)" aria-haspopup="menu" @click="more">{{ t("sessionTabs.more") }}<ChevronDown class="size-3.5" /></button>
      <button v-for="x in files" :key="x.id" type="button" role="tab" :aria-selected="x.active" :class="chip(x.active)" @click="editor.activate(x.id)">
        <FileIcon :name="x.path" />{{ fileName(x.path) }}
      </button>
    </div>
    <SessionLinks class="max-h-[45%] overflow-y-auto" />
    <SessionMessages />
    <div class="relative min-h-0 flex-1">
      <KeepAlive :max="12">
        <TabContent v-if="editor.shownTab" :key="editor.shownTab.id" :tab="editor.shownTab" />
        <SessionPanel v-else key="transcript" panel="transcript" />
      </KeepAlive>
    </div>
  </main>
</template>
