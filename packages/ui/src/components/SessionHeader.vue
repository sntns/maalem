<script setup lang="ts">
import { Check, ChevronDown, Ellipsis, List, Play, Plus } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import RenameField from "./RenameField.vue";
import { Button } from "@/components/ui/button";
import { navShown } from "@/lib/activity";
import { TONE_CLASS } from "@/lib/attention";
import { openMenuUnder } from "@/lib/contextmenu";
import { diffTotals, parseDiff } from "@/lib/diff";
import { askNewSession, showSessions } from "@/lib/newsession";
import { previewEntries, previewSub } from "@/lib/preview";
import { sessionMenu } from "@/lib/sessionmenu";
import { openChanges, openTurn, shownPanel } from "@/lib/sessionviews";
import { reviewEntry } from "@/lib/turns";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * The top of a session page: its title, then what opens beside the Transcript (Files, Aperçu, the turns to review) and the
 * session's menu, which also tells its state and branch. The state is only written here when it asks something of the person.
 */
const store = useMaalem();
const editor = useEditor();
const { t } = useI18n();
const s = computed(() => store.selected!);

const totals = computed(() => diffTotals((store.diffs[s.value.id] ?? []).flatMap((p) => parseDiff(p.diff))));
const entry = computed(() => reviewEntry({ unread: store.unseenTurns.length, reviewer: !!s.value.reviewOf, adds: totals.value.adds, dels: totals.value.dels }));
const shown = computed(() => shownPanel());
const waiting = computed(() => s.value.state === "waiting-approval" || s.value.pendingApprovals > 0);
const about = computed(() => [s.value.title, `${t(`stateBadge.${s.value.state}`)} · ${s.value.mounts.map((m) => `${m.name} ${m.branch}`).join(" + ")}`, s.value.cwd].join("\n"));

/** A button of the header shows its view, or puts it away when it is the one on screen. */
function toggle(panel: "files" | "preview") {
  if (shown.value === panel) return editor.closePane();
  // a view with something to show, rather than an empty one
  if (panel === "preview" && previewEntries.value.length && !previewEntries.value.some((e) => e.key === previewSub.value)) previewSub.value = previewEntries.value[0]!.key;
  editor.openPanel(panel);
}
/** With the left column away the title is how one goes to another session: the workspace's, newest first (reviewers are reached from the Review). */
const SWITCH_MAX = 12;
function switchMenu(e: MouseEvent) {
  const listed = store.wsSessions.filter((x) => !x.reviewOf && x.state !== "closed");
  // the open session is always in it, even an old one
  const some = listed.slice(0, SWITCH_MAX);
  if (!some.some((x) => x.id === s.value.id)) some.push(s.value);
  openMenuUnder(e, [
    ...some.map((x) => ({ label: x.title, icon: x.id === s.value.id ? Check : undefined, action: () => store.select(x.id) })),
    listed.length > SWITCH_MAX && { label: t("sessionHeader.allSessions", { count: listed.length }), icon: List, action: showSessions },
    { separator: true },
    { label: t("sessionPicker.newSession"), icon: Plus, action: askNewSession },
  ]);
}
</script>

<template>
  <header class="window-bar flex min-h-12 min-w-0 shrink-0 items-center gap-2 overflow-hidden border-b px-4 py-1.5">
    <RenameField v-if="store.renaming === s.id" :key="s.id" />
    <!-- a double click renames, in both -->
    <button v-else-if="!navShown()" type="button" data-no-drag class="-ml-1.5 flex min-w-24 items-center gap-1 rounded px-1.5 py-0.5 text-sm font-semibold hover:bg-accent" :title="t('sessionHeader.switchTitle', { title: s.title })" aria-haspopup="menu" @click="switchMenu" @dblclick="store.renaming = s.id">
      <span class="truncate">{{ s.title }}</span><ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
    </button>
    <h1 v-else data-no-drag class="min-w-16 cursor-default truncate text-sm font-semibold" :title="about" @dblclick="store.renaming = s.id">{{ s.title }}</h1>
    <span class="sr-only">{{ t(`stateBadge.${s.state}`) }}</span>
    <div class="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-2">
      <button v-if="waiting" type="button" :class="cn('px-1 text-[0.8125rem] font-medium hover:underline', TONE_CLASS.waiting.text)" @click="editor.showTranscript()">{{ t("stateBadge.waiting-approval") }}</button>
      <span v-else-if="s.state === 'failed'" :class="cn('px-1 text-[0.8125rem] font-medium', TONE_CLASS.error.text)">{{ t("stateBadge.failed") }}</span>
      <Button v-if="s.resumable" size="sm" variant="outline" class="shrink-0" @click="store.resume()"><Play class="size-3.5" /> {{ t("app.resume") }}</Button>
      <Button size="sm" :variant="shown === 'files' ? 'secondary' : 'outline'" class="shrink-0" :aria-pressed="shown === 'files'" :title="t('sessionHeader.filesTitle')" @click="toggle('files')">{{ t("session.files") }}</Button>
      <Button size="sm" :variant="shown === 'preview' ? 'secondary' : 'outline'" class="shrink-0" :aria-pressed="shown === 'preview'" @click="toggle('preview')">{{ t("session.preview") }}</Button>
      <!-- turns left to read open on the first one; else the session's changes, what main lacks -->
      <Button v-if="entry.kind === 'unread'" size="sm" :variant="shown === 'review' ? 'secondary' : 'default'" class="shrink-0" :title="t('sessionHeader.unreadTitle')" @click="openTurn()">{{ t("sessionHeader.unread", { count: entry.count }, entry.count) }}</Button>
      <Button v-else size="sm" :variant="shown === 'review' ? 'secondary' : 'outline'" class="shrink-0" :aria-pressed="shown === 'review'" :title="t('sessionHeader.changesTitle')" @click="shown === 'review' ? editor.closePane() : openChanges()">
        {{ t("session.review") }}<span v-if="entry.adds || entry.dels" class="hidden text-xs tabular-nums lg:inline"><span class="text-emerald-400">+{{ entry.adds }}</span> <span class="text-red-400">−{{ entry.dels }}</span></span>
      </Button>
      <Button size="icon-sm" variant="ghost" class="-mr-1.5 shrink-0" :title="t('common.more')" :aria-label="t('common.more')" aria-haspopup="menu" @click="(e: MouseEvent) => openMenuUnder(e, sessionMenu(s, { where: 'page' }))"><Ellipsis class="size-4" /></Button>
    </div>
  </header>
</template>
