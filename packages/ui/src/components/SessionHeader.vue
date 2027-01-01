<script setup lang="ts">
import { Check, ChevronDown, Ellipsis, LayoutGrid, List, Play, Plus } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import RenameField from "./RenameField.vue";
import { Button } from "@/components/ui/button";
import { navShown } from "@/lib/activity";
import { TONE_CLASS, sessionSaid } from "@/lib/attention";
import { openMenuUnder } from "@/lib/contextmenu";
import { askNewSession, showSessions } from "@/lib/newsession";
import { sessionMenu } from "@/lib/sessionmenu";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * The top of a session page: its title, what it asks of the person (written only then), Resume, and the session's menu, which also
 * tells its state and branch. What there is to look at is in the row of tabs right under it (`SessionTabs.vue`).
 */
const store = useMaalem();
const editor = useEditor();
const { t } = useI18n();
const s = computed(() => store.selected!);

const waiting = computed(() => s.value.state === "waiting-approval" || s.value.pendingApprovals > 0);
const about = computed(() => [s.value.title, `${t(`stateBadge.${s.value.state}`)} · ${s.value.mounts.map((m) => `${m.name} ${m.branch}`).join(" + ")}`, s.value.cwd].join("\n"));

/** With the left column away the title is how one goes to another session: the workspace's, newest first (reviewers are reached from the Review). */
const SWITCH_MAX = 12;
function switchMenu(e: MouseEvent) {
  const listed = store.wsSessions.filter((x) => !x.reviewOf && x.state !== "closed");
  // the open session is always in it, even an old one
  const some = listed.slice(0, SWITCH_MAX);
  if (!some.some((x) => x.id === s.value.id)) some.push(s.value);
  openMenuUnder(e, [
    ...some.map((x) => {
      const item = store.attention.find((a) => a.sessionId === x.id);
      return { label: x.title, icon: x.id === s.value.id ? Check : undefined, hint: sessionSaid(x, item), waits: !!item && item.kind !== "done", action: () => store.select(x.id) };
    }),
    listed.length > SWITCH_MAX && { label: t("sessionHeader.allSessions", { count: listed.length }), icon: List, action: showSessions },
    { separator: true },
    { label: t("overview.title"), icon: LayoutGrid, action: () => store.showOverview() },
    { label: t("sessionPicker.newSession"), icon: Plus, action: askNewSession },
  ]);
}
</script>

<template>
  <header class="window-bar flex min-h-12 min-w-0 shrink-0 items-center gap-2 overflow-hidden px-5 pt-1.5">
    <RenameField v-if="store.renaming === s.id" :key="s.id" />
    <!-- a double click renames, in both -->
    <button v-else-if="!navShown()" type="button" data-no-drag class="-ml-1.5 flex min-w-24 items-center gap-1 rounded px-1.5 py-0.5 text-sm font-semibold hover:bg-accent" :title="t('sessionHeader.switchTitle', { title: s.title })" aria-haspopup="menu" @click="switchMenu" @dblclick="store.renaming = s.id">
      <span class="truncate">{{ s.title }}</span><ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
    </button>
    <h1 v-else data-no-drag class="min-w-16 cursor-default truncate text-sm font-semibold" :title="about" @dblclick="store.renaming = s.id">{{ s.title }}</h1>
    <span class="sr-only">{{ t(`stateBadge.${s.state}`) }}</span>
    <div class="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-2">
      <!-- the request itself is in the Transcript: said here only while the pane covers it -->
      <button v-if="waiting && editor.view.maximized" type="button" :class="cn('px-1 text-[0.8125rem] font-medium hover:underline', TONE_CLASS.waiting.text)" @click="editor.showTranscript()">{{ t("stateBadge.waiting-approval") }}</button>
      <span v-if="s.state === 'failed'" :class="cn('px-1 text-[0.8125rem] font-medium', TONE_CLASS.error.text)">{{ t("stateBadge.failed") }}</span>
      <Button v-if="s.resumable" size="sm" variant="outline" class="shrink-0" @click="store.resume()"><Play class="size-3.5" /> {{ t("app.resume") }}</Button>
      <Button size="icon-sm" variant="ghost" class="-mr-1.5 shrink-0" :title="t('common.more')" :aria-label="t('common.more')" aria-haspopup="menu" @click="(e: MouseEvent) => openMenuUnder(e, sessionMenu(s, { where: 'page' }))"><Ellipsis class="size-4" /></Button>
    </div>
  </header>
</template>
