<script setup lang="ts">
import { Check, ChevronDown, Ellipsis, Eye, FolderTree, GitBranch, GitCompareArrows, List, Play, Plus, ShieldCheck } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import ParentSessionLink from "./ParentSessionLink.vue";
import RenameField from "./RenameField.vue";
import StateBadge from "./StateBadge.vue";
import { Button } from "@/components/ui/button";
import { openMenuUnder } from "@/lib/contextmenu";
import { REVIEW } from "@/lib/editorlayout";
import { diffTotals, parseDiff } from "@/lib/diff";
import { activate, isActive } from "@/lib/activity";
import { askNewSession, showSessions } from "@/lib/newsession";
import { hiddenPreviewEntries, previewEntries } from "@/lib/preview";
import { isShown, openChanges, openTurn, openView, previewView } from "@/lib/sessionviews";
import { reviewEntry } from "@/lib/turns";
import { TONE_CLASS } from "@/lib/attention";
import { cn } from "@/lib/utils";
import { sessionMenu } from "@/lib/sessionmenu";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * The top of a session page: its title, which is also how one goes to another session, its state and branch, then what
 * opens beside the Transcript (Review, Aperçu) and the session's menu. Everything on the right gives way before the title.
 */
const store = useMaalem();
const editor = useEditor();
const { t } = useI18n();
const s = computed(() => store.selected!);

const totals = computed(() => diffTotals((store.diffs[s.value.id] ?? []).flatMap((p) => parseDiff(p.diff))));
const reviewShown = computed(() => editor.shownTab?.id === REVIEW);
const entry = computed(() => reviewEntry({ unread: store.unseenTurns.length, reviewer: !!s.value.reviewOf, adds: totals.value.adds, dels: totals.value.dels }));
const previewShown = computed(() => editor.shownTab?.kind === "panel" && editor.shownTab.panel === "preview");

/** The sessions of the workspace (reviewers are reached from the Review), newest first, then the way to start one. */
const SWITCH_MAX = 12;
function switchMenu(e: MouseEvent) {
  const listed = store.wsSessions.filter((x) => !x.reviewOf && x.state !== "closed");
  // the open session is always in it, even an old one
  const shown = listed.slice(0, SWITCH_MAX);
  if (!shown.some((x) => x.id === s.value.id)) shown.push(s.value);
  openMenuUnder(e, [
    ...shown.map((x) => ({ label: x.title, icon: x.id === s.value.id ? Check : undefined, hint: t(`stateBadge.${x.state}`), action: () => store.select(x.id) })),
    listed.length > SWITCH_MAX && { label: t("sessionHeader.allSessions", { count: listed.length }), icon: List, action: showSessions },
    { separator: true },
    { label: t("sessionPicker.newSession"), icon: Plus, action: askNewSession },
  ]);
}
/** The Aperçu's views offered for this session first, the others after a line. */
function previewMenu(e: MouseEvent) {
  const item = (entry: (typeof previewEntries.value)[number]) => {
    const v = previewView(entry);
    return { label: v.label, icon: isShown(v) ? Check : v.icon, action: () => openView(v) };
  };
  openMenuUnder(e, [...previewEntries.value.map(item), { separator: true }, ...hiddenPreviewEntries.value.map(item)]);
}
</script>

<template>
  <header class="window-bar flex min-w-0 items-center gap-2 overflow-hidden border-b px-3 py-1 text-xs">
    <RenameField v-if="store.renaming === s.id" :key="s.id" />
    <!-- one click: the other sessions; a double click renames (the menu opens and closes on the way) -->
    <button v-else type="button" data-no-drag class="flex min-w-28 items-center gap-1 rounded px-1.5 py-0.5 text-sm font-semibold hover:bg-accent" :title="t('sessionHeader.switchTitle', { title: s.title })" aria-haspopup="menu" @click="switchMenu" @dblclick="store.renaming = s.id">
      <span class="truncate">{{ s.title }}</span><ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
    </button>
    <ParentSessionLink v-if="s.parentId" :parent-id="s.parentId" />
    <span class="flex shrink-0 items-center gap-1 text-muted-foreground"><StateBadge :state="s.state" /><span class="hidden lg:inline">{{ t(`stateBadge.${s.state}`) }}</span></span>
    <span class="flex min-w-0 items-center gap-1 font-mono text-muted-foreground" :title="s.cwd">
      <GitBranch class="size-3 shrink-0" /><span class="truncate">{{ s.mounts[0]?.branch }}</span>
      <span v-if="s.mounts.length > 1" class="hidden truncate 2xl:inline"> · {{ s.mounts.map((m) => m.name).join(" + ") }}</span>
    </span>
    <!-- this session's files, in a column beside the Transcript (the bar has no Files icon: files belong to a session) -->
    <Button size="sm" :variant="isActive('explorer') ? 'secondary' : 'ghost'" data-no-drag class="h-7 shrink-0 gap-1.5 px-2" :aria-pressed="isActive('explorer')" :title="t('sessionHeader.filesTitle')" :aria-label="t('session.files')" @click="activate('explorer')"><FolderTree class="size-3.5" /><span class="hidden md:inline">{{ t("session.files") }}</span></Button>
    <span v-if="store.meta.confinement?.mode === 'files'" class="flex shrink-0 items-center gap-1 text-emerald-500" :title="t('app.confinedTitle', { writable: store.meta.confinement.writable?.join(', ') ?? '', denyRead: store.meta.confinement.denyRead?.join(', ') ?? '' })"><ShieldCheck class="size-3.5" /><span class="hidden xl:inline">{{ t("app.confined") }}</span></span>
    <span v-if="s.createdBy && s.createdBy !== store.me?.id" class="hidden truncate text-muted-foreground xl:inline">{{ t("app.by", { name: store.userName(s.createdBy) }) }}</span>
    <div class="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-1.5">
      <Button v-if="s.resumable" size="sm" variant="outline" class="h-7 shrink-0" @click="store.resume()"><Play class="size-3.5" /> {{ t("app.resume") }}</Button>
      <!-- turns left to read: a pastille that opens the first one; else the session's totals, which open what main lacks -->
      <button v-if="entry.kind === 'unread'" type="button" data-no-drag :class="cn('flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium', TONE_CLASS.working.text, 'bg-sky-400/15 hover:bg-sky-400/25')" :title="t('sessionHeader.unreadTitle')" @click="openTurn()">
        <span :class="cn('size-1.5 rounded-full', TONE_CLASS.working.dot)" />{{ t("sessionHeader.unread", { count: entry.count }) }}
      </button>
      <Button v-else size="sm" :variant="reviewShown ? 'secondary' : 'ghost'" class="h-7 shrink-0 gap-1.5 px-2 text-muted-foreground" :aria-pressed="reviewShown" :title="t('sessionHeader.changesTitle')" :aria-label="entry.adds || entry.dels ? `${t('sessionHeader.changesTitle')} +${entry.adds} −${entry.dels}` : t('sessionHeader.changesTitle')" @click="reviewShown ? editor.closePane() : openChanges()">
        <GitCompareArrows class="size-3.5" />
        <span v-if="entry.adds || entry.dels" class="font-mono tabular-nums"><span class="text-emerald-400">+{{ entry.adds }}</span> <span class="text-red-400">−{{ entry.dels }}</span></span>
      </Button>
      <Button size="sm" :variant="previewShown ? 'secondary' : 'outline'" class="h-7 shrink-0 gap-1 px-2" :title="t('session.preview')" :aria-label="t('session.preview')" aria-haspopup="menu" @click="previewMenu"><Eye class="size-3.5" /> <span class="hidden lg:inline">{{ t("session.preview") }}</span> <ChevronDown class="size-3 text-muted-foreground" /></Button>
      <Button size="sm" variant="outline" class="h-7 w-7 shrink-0 p-0" :title="t('common.more')" :aria-label="t('common.more')" aria-haspopup="menu" @click="(e: MouseEvent) => openMenuUnder(e, sessionMenu(s, { where: 'page' }))"><Ellipsis class="size-4" /></Button>
    </div>
  </header>
</template>
