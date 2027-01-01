<script setup lang="ts">
import { DEFAULT_AGENT } from "@maalem/protocol";
import { Bot, ChevronDown, Eye, FileDiff, MessageSquarePlus, Send } from "@lucide/vue";
import { computed, nextTick, onActivated, onDeactivated, reactive, ref, shallowReactive, watch } from "vue";
import { useI18n } from "vue-i18n";
import Counts from "./Counts.vue";
import ReviewBar from "./ReviewBar.vue";
import ReviewFiles from "./ReviewFiles.vue";
import ReviewTree from "./ReviewTree.vue";
import TurnStrip from "./TurnStrip.vue";
import SideColumn from "./SideColumn.vue";
import DiffLines from "./DiffLines.vue";
import Markdown from "./Markdown.vue";
import { besideFile, type FileLink } from "@/lib/filelink";
import WhenNear from "./WhenNear.vue";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { type DiffFile, type DiffLine, parseDiff } from "@/lib/diff";
import { highlightDiffFile, type ThemedToken } from "@/lib/highlight";
import { anchorComments, lineKey } from "@/lib/review";
import { fileName, groupFiles } from "@/lib/reviewgroups";
import ReviewComment from "./ReviewComment.vue";
import { createDiffLoader } from "@/lib/diffloader";
import { openTurn } from "@/lib/sessionviews";
import { turnsByFile } from "@/lib/turns";
import { isMobile } from "@/lib/mobile";
import { cn } from "@/lib/utils";
import { formatTag } from "@/i18n";
import AgentIcon from "./AgentIcon.vue";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

const { t } = useI18n();
const store = useMaalem();
// the daemon keeps pushing what the default branch does not have (the counters read it): what is shown is asked for, again whenever that moves
const pushed = computed(() => (store.selectedId ? store.diffs[store.selectedId] : undefined));
const turns = computed(() => (store.selectedId ? (store.events[store.selectedId] ?? []).filter((e) => e.kind === "turn_changes") : []));
const scope = computed(() => store.reviewScope.scope);
const seq = computed(() => (scope.value === "turn" ? store.reviewScope.seq ?? turns.value.at(-1)?.seq : undefined));
type Answer = Awaited<ReturnType<typeof store.reviewDiff>>;
const narrow = ref<(Answer & { key: string }) | null>(null);
const narrowKey = computed(() => `${store.selectedId}:${scope.value}:${seq.value ?? ""}`);
// what was delivered changes what "not on the default branch yet" holds, with the worktree's diff unchanged
const landed = computed(() => (store.selectedId ? (store.sessionDelivery[store.selectedId] ?? []).map((i) => i.state).join() : ""));
// what is asked and when (lib/diffloader.ts): a turn once, nothing while closed, a late answer never shown for another key
const fetch = (key: string) => {
  const [id, sc, sq] = key.split(":");
  return store.reviewDiff(id!, sc as typeof scope.value, sq ? Number(sq) : undefined);
};
const loader = createDiffLoader<Answer>({
  fetch,
  immutable: (key) => key.split(":")[1] === "turn",
  show: (key, a) => void (narrow.value = a ? { ...a, key } : null),
});
const wantedKey = computed(() => (!store.selectedId || (scope.value === "turn" && !seq.value) ? null : narrowKey.value));
watch(wantedKey, (k) => loader.want(k), { immediate: true });
// everything since the start, only for comments that what is shown does not place (see `orphans`)
const whole = ref<(Answer & { key: string }) | null>(null);
const wholeLoader = createDiffLoader<Answer>({ fetch, immutable: () => false, show: (key, a) => void (whole.value = a ? { ...a, key } : null) });
watch([pushed, landed], () => [loader, wholeLoader].forEach((l) => l.moved()));
onDeactivated(() => [loader, wholeLoader].forEach((l) => l.deactivate()));
// what it opened on stays while it is read (also for a pane restored open, or another session shown in it)
onActivated(() => {
  store.pinReviewScope();
  [loader, wholeLoader].forEach((l) => l.activate());
});
watch(() => store.selectedId, () => store.pinReviewScope());
const answer = computed(() => (narrow.value?.key === narrowKey.value ? narrow.value : null));
const commits = computed(() => answer.value?.commits ?? []);
const state = computed(() => (scope.value === "turn" && !seq.value ? [] : answer.value?.parts));
// One diff per repository; with several repos, file paths are qualified `<repo>/<path>` (same as the daemon's file API).
const changed = computed(() => {
  const parts = state.value ?? [];
  return parts.flatMap((p) => parseDiff(p.diff).map((f) => (parts.length > 1 ? { ...f, path: `${p.mount}/${f.path}` } : f)));
});
// beside the Transcript the pane is narrow: a list of the files instead of the tree, which comes back when the pane takes the whole width
const editor = useEditor();
const wide = computed(() => editor.view.maximized);
const groups = computed(() => groupFiles([...changed.value]));
const folderOf = computed(() => new Map(groups.value.flatMap((g) => g.files.map((f) => [f.path, g.label] as const))));
// the diffs come in the order of the list above them; beside the tree, in the tree's
const files = computed(() => (wide.value && !isMobile.value ? changed.value : groups.value.flatMap((g) => g.files)));
/** A phone has no list: each folder's name stands before its first file. */
const heads = computed(() => new Map(isMobile.value ? groups.value.map((g) => [g.files[0]!.path, g]) : []));

// Syntax colours arrive after the plain diff is shown (progressive enhancement).
// Cache key = path + content hash, so an edit that keeps the same +/- counts is still re-highlighted.
const tokens = shallowReactive<Record<string, (ThemedToken[] | null)[]>>({});
/** The file each was coloured from ("" = its diff alone): coloured again when it is read, or read again. */
const colouredFrom = new Map<string, string>();

function fingerprint(f: DiffFile): string {
  let h = 2166136261;
  for (const l of f.lines) for (let i = 0; i < l.text.length; i++) h = Math.imul(h ^ l.text.charCodeAt(i), 16777619);
  return `${f.path}|${f.lines.length}|${h >>> 0}`;
}
const keyOf = new WeakMap<DiffFile, string>();

// A session can change a hundred files: only those that came near the screen are drawn and coloured. All of them at once are more
// than a hundred thousand elements, and every resize of a panel then takes a quarter of a second.
const near = reactive(new Set<string>());
watch(() => `${store.selectedId}:${store.reviewScope.scope}:${store.reviewScope.seq}`, () => near.clear()); // before the colours below: another session starts from its own first files
const heightOf = (f: DiffFile) => f.lines.length * 20 + 8;


// ---- review comments
interface Anchor { path: string; side: "old" | "new"; line: number; lineText: string }
const draft = ref<Anchor | null>(null);
const draftText = ref("");
const general = ref("");

function anchorOf(path: string, l: DiffLine): Anchor | null {
  if (l.type === "del" && l.oldNo) return { path, side: "old", line: l.oldNo, lineText: l.text };
  if ((l.type === "add" || l.type === "ctx") && l.newNo) return { path, side: "new", line: l.newNo, lineText: l.text };
  return null;
}
const sameAnchor = (a: Anchor | null, b: Anchor | null) => !!a && !!b && a.path === b.path && a.side === b.side && a.line === b.line;

const pick = (path: string, l: DiffLine) => {
  const a = anchorOf(path, l);
  if (a) startDraft(a);
};
const showResolved = ref(false);
const visible = computed(() => store.sessionComments.filter((c) => showResolved.value || c.status !== "resolved"));
// on a turn, its own deleted lines' comments are placed (lib/review.ts); elsewhere they are listed with their turn
const anchored = computed(() => anchorComments(files.value, visible.value, seq.value));
// a comment on a line that another scope shows is not an orphan: only the whole session's diff can say a line is gone
// (a deleted line of a turn is only placed on its turn: listed here elsewhere, with a way to it)
const placedHere = computed(() => new Set([...anchored.value.at.values()].flat().map((x) => x.comment.id)));
const loose = computed(() => visible.value.filter((c) => !placedHere.value.has(c.id)));
const wholeKey = computed(() => (store.selectedId && loose.value.length ? `${store.selectedId}:all:` : null));
watch(wholeKey, (k) => wholeLoader.want(k), { immediate: true });
const orphans = computed(() => {
  if (!whole.value || whole.value.error || whole.value.key !== wholeKey.value) return []; // not known yet
  const parts = whole.value.parts;
  return anchorComments(parts.flatMap((p) => parseDiff(p.diff).map((f) => ({ ...f, path: parts.length > 1 ? `${p.mount}/${f.path}` : f.path }))), loose.value).orphans;
});
const turnNo = (s?: number) => (s === undefined ? undefined : store.turns.find((x) => x.seq === s)?.n);
const commentsAt = (path: string, i: number) => anchored.value.at.get(lineKey(path, i)) ?? [];
// reviewer agents: another session reads this diff and proposes comments for a person to triage
const reviewers = computed(() => store.sessions.filter((s) => s.reviewOf === store.selectedId));
const reviewAgent = ref("");
const usableAgents = computed(() => store.agents.filter((a) => a.available));
watch(usableAgents, (l) => { if (!l.some((a) => a.id === reviewAgent.value)) reviewAgent.value = l.find((a) => a.id === store.setting<string>("sessions.defaultAgent"))?.id ?? l.find((a) => a.id === DEFAULT_AGENT)?.id ?? l[0]?.id ?? ""; }, { immediate: true });
const showCommits = ref(false);
const shownTurn = computed(() => store.turns.find((x) => x.seq === seq.value));
const reviewing = computed(() => reviewers.value.some((s) => s.state === "working" || s.state === "starting"));
const canReview = computed(() => !!store.selected && !store.selected.reviewOf && (store.selected.state === "idle" || store.selected.state === "suspended") && !reviewing.value);
const acceptAll = () => store.proposedComments.forEach((c) => store.setCommentStatus(c.id, "open"));
const resolvedCount = computed(() => store.sessionComments.filter((c) => c.status === "resolved").length);

function startDraft(a: Anchor) {
  draft.value = a;
  draftText.value = "";
}
function saveDraft() {
  if (!draft.value || !draftText.value.trim()) return;
  store.addComment({ ...draft.value, text: draftText.value.trim(), ...(seq.value !== undefined ? { turn: seq.value } : {}) });
  draft.value = null;
}
// The agent can't take a new prompt while it works or waits on an approval.
const canSend = computed(() => store.selected?.state === "idle" || store.selected?.state === "suspended");
function sendReview() {
  store.sendReview(general.value);
  general.value = "";
}
// Switching session drops an unsaved draft: it would point at another worktree.
watch(() => store.selectedId, () => (draft.value = null));

/** The file last gone to from the tree: the turn strip underlines the turns that touched it. */
const lookedAt = ref<string>();
watch(() => store.selectedId, () => (lookedAt.value = undefined));
const byFile = computed(() => turnsByFile(store.turns));
const goToTurn = (n: number) => {
  const target = store.turns.find((x) => x.n === n);
  if (target) openTurn(target.seq);
};
// the tree jumps to a file's diff
async function goto(path: string) {
  lookedAt.value = path;
  near.add(path);
  await nextTick();
  // at once: a smooth scroll would go past, and draw, every file on the way
  document.getElementById(`diff-${path}`)?.scrollIntoView({ block: "start" });
}

// the files whose surroundings were asked for: read then, and again when the agent changes them
const needed = reactive(new Set<string>());
const key = (path: string) => `${store.selectedId}\0${path}`;
function need(path: string) {
  if (!store.selectedId || needed.has(key(path))) return;
  needed.add(key(path));
  store.loadSessionFile(store.selectedId, path);
}
// a Markdown file can also be read as it renders: the file as the worktree holds it, whatever the diff on screen is of
const previewing = reactive(new Set<string>());
const canPreview = (f: DiffFile) => f.status !== "deleted" && /\.(md|markdown)$/i.test(f.path);
function togglePreview(path: string) {
  if (previewing.delete(key(path))) return;
  previewing.add(key(path));
  near.add(path);
  need(path);
}
function openLinked(from: string, link: FileLink) {
  const path = besideFile(from, link.path);
  if (path && store.selectedId) editor.openSessionFile(store.selectedId, path, link.line);
}
/** The diff each file was last read for: it is read again when its own changes, not at every step of the agent. */
const readFor = new Map<string, string>();
const contentOf = (path: string) => {
  if (!needed.has(key(path))) return undefined; // what was read for another view may be out of date: asked for again
  const c = store.selectedId ? store.sessionFile(store.selectedId, path) : null;
  return c ? (c.binary || c.truncated ? "" : c.content) : undefined; // "": too large to unfold
};
watch(
  [files, () => files.value.map((f) => (near.has(f.path) ? contentOf(f.path) : undefined))],
  ([fs, contents]) => {
    const sid = store.selectedId;
    fs.forEach((f, i) => {
      if (!sid || !near.has(f.path)) return;
      const id = fingerprint(f);
      keyOf.set(f, id);
      // a new or deleted file is whole in its diff
      if (f.status !== "added" && f.status !== "deleted" && f.lines.length) need(f.path);
      if (needed.has(key(f.path)) && readFor.get(key(f.path)) !== id) {
        if (readFor.has(key(f.path))) store.loadSessionFile(sid, f.path);
        readFor.set(key(f.path), id);
      }
      const from = contents[i] ?? "";
      if (colouredFrom.get(id) === from) return;
      colouredFrom.set(id, from);
      void highlightDiffFile(f, from).then((x) => { if (colouredFrom.get(id) === from) tokens[id] = x; }).catch(() => {});
    });
  },
  { immediate: true },
);
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
  <ReviewBar :scope="scope" :seq="seq" :commits="commits" :can-review="canReview" :reviewing="reviewing" @commits="showCommits = !showCommits" @review="store.startReview(reviewAgent)" />
  <!-- the numbers and the files below leave it out: said where one reads them -->
  <p v-for="w in store.outside[store.selectedId ?? ''] ?? []" :key="w.dir" class="shrink-0 break-words border-b px-4 py-2 text-xs text-amber-300" :title="w.dir">{{ t(w.branch ? "diffView.outsideOn" : "diffView.outside", { name: w.name, branch: w.branch ?? "", count: w.files }, w.files) }}</p>
  <SideColumn name="review">
  <template v-if="files.length && !isMobile && wide" #side><ReviewTree :files="files" :touched-by="byFile.byFile" :capped="byFile.capped" :turn="scope === 'turn' ? shownTurn?.n : undefined" @goto="goto" @turn="goToTurn" /></template>
  <div data-scroller class="min-h-0 min-w-0 flex-1 overflow-y-auto">
    <TurnStrip v-if="wide && !isMobile && scope === 'turn' && store.turns.some((x) => x.n !== undefined)" :seq="seq" :file="lookedAt" :touched-by="byFile.byFile" />
    <ul v-if="showCommits && commits.length" class="max-h-56 overflow-auto border-b px-4 py-2 text-xs">
      <li v-for="c in commits" :key="c.mount + c.hash" class="flex items-center gap-2 py-0.5" :class="c.onMain && 'text-muted-foreground'">
        <span class="shrink-0 font-mono text-muted-foreground">{{ c.hash.slice(0, 7) }}</span>
        <span class="min-w-0 truncate">{{ c.subject }}</span>
        <span v-if="c.onMain" class="shrink-0 rounded border px-1 text-[0.625rem]">{{ t("reviewBar.onMain") }}</span>
        <span class="ml-auto shrink-0 tabular-nums text-muted-foreground">{{ new Date(c.at).toLocaleDateString(formatTag) }}</span>
      </li>
    </ul>
    <!-- what the agent said of it: beside the Transcript it is read there -->
    <div v-if="scope === 'turn' && shownTurn && (shownTurn.outside || (shownTurn.opening && (wide || isMobile)))" class="border-b px-4 py-2 text-xs">
      <template v-if="shownTurn.outside"><span class="text-muted-foreground">{{ t("reviewBar.outsideWhat") }}</span></template>
      <template v-else><p class="line-clamp-2 text-muted-foreground" :title="`${t('reviewBar.opening')} : ${shownTurn.opening}`"><span class="sr-only">{{ t("reviewBar.opening") }} </span>« {{ shownTurn.opening }} »</p></template>
    </div>
    <p v-if="!state" class="p-4 text-sm text-muted-foreground">{{ t("diffView.loading") }}</p>
    <p v-else-if="answer?.error" class="p-4 text-sm text-red-400">{{ answer.error }}</p>
    <div v-else-if="!files.length && !store.sessionComments.length" class="grid place-items-center p-10 text-center text-sm text-muted-foreground">
      {{ scope === "turn" && !turns.length ? t("reviewBar.noTurn") : scope === "pending" && commits.length ? t("reviewBar.noPending") : t("diffView.noChanges") }}
    </div>
    <div v-else class="flex flex-col">
      <p v-if="store.selected?.reviewOf" class="px-4 py-2 text-xs text-muted-foreground">{{ t("diffView.reviewerSession") }}</p>
      <ReviewFiles v-if="!wide && !isMobile && files.length > 1" :key="narrowKey" :groups="groups" :current="files.some((f) => f.path === lookedAt) ? lookedAt : files[0]?.path" @goto="goto" />
      <div v-if="reviewers.length" class="flex flex-wrap items-center gap-2 px-4 pb-2 text-xs text-muted-foreground">
        {{ t("diffView.reviews") }}
        <button v-for="r in reviewers" :key="r.id" type="button" class="flex items-center gap-1 rounded border px-1.5 py-0.5 hover:bg-accent" @click="store.select(r.id)"><AgentIcon :agent="r.agent" /> {{ store.agents.find((a) => a.id === r.agent)?.label ?? r.agent }} · {{ r.state === "working" || r.state === "starting" ? t("diffView.working") : t("diffView.done") }}</button>
      </div>
      <div v-if="store.sessionComments.length" class="sticky top-2 z-20 mx-4 mb-3 flex flex-col gap-2 rounded-lg border bg-card/95 p-3 shadow-lg backdrop-blur">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <MessageSquarePlus class="size-4 text-amber-400" />
          <span v-if="store.proposedComments.length" class="flex items-center gap-1.5 rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-300"><Bot class="size-3.5" /> {{ t("diffView.proposedByAgent", { count: store.proposedComments.length }) }} <button type="button" class="underline" @click="acceptAll">{{ t("diffView.acceptAll") }}</button></span>
          <span>{{ t("diffView.toSend", { count: store.openComments.length }) }}</span>
          <span class="text-muted-foreground">· {{ t("diffView.sent", { count: store.sessionComments.filter((c) => c.status === "sent").length }) }}</span>
          <label v-if="resolvedCount" class="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input v-model="showResolved" type="checkbox" class="accent-primary" /> {{ t("diffView.showResolved", { count: resolvedCount }) }}
          </label>
        </div>
        <template v-if="store.openComments.length">
          <Textarea v-model="general" rows="2" :placeholder="t('diffView.generalPlaceholder')" class="min-h-0 text-sm" />
          <div class="flex items-center justify-end gap-3">
            <span v-if="!canSend" class="text-xs text-muted-foreground">{{ t("diffView.agentMustBeIdle") }}</span>
            <Button size="sm" :disabled="!canSend" @click="sendReview"><Send class="size-4" /> {{ t("diffView.sendReview") }}</Button>
          </div>
        </template>
        <div v-if="orphans.length" class="flex flex-col gap-1.5 border-t pt-2">
          <p class="text-xs text-muted-foreground">{{ t("diffView.orphans") }}</p>
          <ReviewComment v-for="c in orphans" :key="c.id" :comment="c" orphan>
            <button v-if="c.side === 'old' && turnNo(c.turn)" type="button" class="text-[0.6875rem] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" @click="openTurn(c.turn)">{{ t("diffView.deletedInTurn", { n: turnNo(c.turn) }) }}</button>
          </ReviewComment>
        </div>
      </div>
      <template v-for="(f, at) in files" :key="`${narrowKey}:${f.path}`">
      <p v-if="heads.has(f.path)" class="flex gap-2 border-t px-4 pb-1 pt-3 text-xs text-muted-foreground"><span class="min-w-0 truncate">{{ heads.get(f.path)!.label || t("reviewTree.root") }}</span><span v-if="files.length > 1" class="ml-auto shrink-0">{{ t("turnStrip.files", { count: heads.get(f.path)!.files.length }, heads.get(f.path)!.files.length) }}</span></p>
      <Collapsible :id="`diff-${f.path}`" :default-open="!isMobile || files.length === 1" v-slot="{ open }" :class="at > 0 && 'border-t'">
        <div class="sticky top-0 z-10 flex h-8 items-center bg-background/95 backdrop-blur">
        <CollapsibleTrigger class="group/file flex h-full min-w-0 flex-1 items-center gap-2 px-4 text-left font-mono text-xs hover:bg-accent">
          <ChevronDown class="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=closed]/file:-rotate-90" />
          <span class="min-w-0 shrink truncate font-medium" :title="f.path">{{ fileName(f.path) }}</span>
          <span v-if="!isMobile && folderOf.get(f.path)" class="min-w-0 shrink-[4] truncate font-sans text-muted-foreground">{{ folderOf.get(f.path) }}</span>
          <span v-if="f.status !== 'modified'" :class="cn('shrink-0 font-sans', f.status === 'added' ? 'text-emerald-400' : 'text-muted-foreground')">{{ t(`diffView.status.${f.status}`) }}</span>
          <Counts class="ml-auto" :adds="f.adds" :dels="f.dels" />
        </CollapsibleTrigger>
          <button v-if="open && canPreview(f)" type="button" class="mr-2 grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" :title="previewing.has(key(f.path)) ? t('diffLines.onlyChanges') : t('artifacts.preview')" :aria-label="previewing.has(key(f.path)) ? t('diffLines.onlyChanges') : t('artifacts.preview')" @click="togglePreview(f.path)"><FileDiff v-if="previewing.has(key(f.path))" class="size-3.5" /><Eye v-else class="size-3.5" /></button>
        </div>
        <CollapsibleContent>
          <div v-if="previewing.has(key(f.path))" class="px-4 py-3">
            <p v-if="scope === 'turn'" class="mb-2 text-xs text-muted-foreground">{{ t("diffView.previewNow") }}</p>
            <p v-if="contentOf(f.path) === undefined" class="text-sm text-muted-foreground">{{ t("fileViewer.loading") }}</p>
            <p v-else-if="!contentOf(f.path)" class="text-sm text-muted-foreground">{{ t("folders.noText") }}</p>
            <Markdown v-else :text="contentOf(f.path)!" @file="openLinked(f.path, $event)" />
          </div>
          <WhenNear v-else :on="near.has(f.path)" :height="heightOf(f)" @near="near.add(f.path)">
          <DiffLines :file="f" :content="contentOf(f.path)" :tokens="tokens[keyOf.get(f) ?? '']" :pickable="isMobile && !draft" @need="need(f.path)" @pick="pick(f.path, $event)">
            <template #gutter="{ line }">
              <button v-if="anchorOf(f.path, line)" type="button" class="absolute left-0.5 top-0.5 hidden size-4 items-center justify-center rounded text-muted-foreground hover:bg-primary hover:text-primary-foreground group-hover:flex" :title="t('diffView.commentLine')" @click="startDraft(anchorOf(f.path, line)!)"><MessageSquarePlus class="size-3" /></button>
            </template>
            <template #after="{ line, at }">
              <ReviewComment v-for="{ comment: c, moved } in commentsAt(f.path, at)" :key="c.id" :comment="c" :moved="moved" />
              <div v-if="sameAnchor(draft, anchorOf(f.path, line))" class="flex flex-col gap-2 border-y bg-muted/40 px-4 py-3 font-sans">
                <Textarea v-model="draftText" rows="3" autofocus :placeholder="t('diffView.draftPlaceholder')" class="text-sm" @keydown.meta.enter="saveDraft" @keydown.ctrl.enter="saveDraft" @keydown.esc="draft = null" />
                <div class="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" @click="draft = null">{{ t("diffView.cancel") }}</Button>
                  <Button size="sm" :disabled="!draftText.trim()" @click="saveDraft">{{ t("diffView.addToReview") }}</Button>
                </div>
              </div>
            </template>
          </DiffLines>
          </WhenNear>
        </CollapsibleContent>
      </Collapsible>
      </template>
    </div>
  </div>
  </SideColumn>
  </div>
</template>
