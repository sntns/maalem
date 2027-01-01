<script setup lang="ts">
import type { HandoffInfo } from "@maalem/protocol";
import { computed, toRaw, watch } from "vue";
import { useI18n } from "vue-i18n";
import Counts from "./Counts.vue";
import MissingRepos from "./MissingRepos.vue";
import PageSection from "./PageSection.vue";
import RequestAnswer from "./RequestAnswer.vue";
import { Button } from "@/components/ui/button";
import { TONE_CLASS, atWork, heldBesides, quickAnswers, railSessions, sessionSaid, sessionTone, waitsUnder, type AttentionItem } from "@/lib/attention";
import { byLog } from "@/lib/bylog";
import { useClock } from "@/lib/clock";
import { openMenu } from "@/lib/contextmenu";
import { countChanges } from "@/lib/diff";
import { isMobile } from "@/lib/mobile";
import { sessionMenu } from "@/lib/sessionmenu";
import { doing, lastAsked, sessionLine } from "@/lib/sessionnow";
import { parentOf, sessionTree } from "@/lib/sessiontree";
import { mergeAsked, requestSaid } from "@/lib/requests";
import { currentPull, openPulls, pullSaid } from "@/lib/pullrequests";
import { checksSaid } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";
import { useEditor } from "@/stores/editor";
import { useMaalem } from "@/stores/maalem";

/**
 * The Overview's first tab: what waits on the person, answerable in place, then one line per open session with what it does and what
 * there is to control of it (changes, turns to review, checks). A sub-session is under the one that started it.
 */
const store = useMaalem();
const { t } = useI18n();

// ---- to decide
const waiting = computed(() => store.attention.filter((i) => i.kind !== "done"));
/** Held too, though its session is closed or waits for something more urgent. */
const besides = computed(() => heldBesides(store.pendingHandoffs, store.attention));
const answers = (i: AttentionItem) => (i.kind === "approval" ? quickAnswers(i.ask) : {});
const handoffOf = (i: AttentionItem) => (i.kind === "handoff" ? store.pendingHandoffs.find((h) => waitsUnder(h) === i.sessionId) : undefined);
const proposal = (i: AttentionItem) => ((h) => (h ? told(h) : ""))(handoffOf(i));
/** The request itself: a message's own text, else what it asks for. */
const told = (h: HandoffInfo) => (h.kind === "message" ? `« ${h.text.split("\n").find((l) => l.trim())?.trim() ?? ""} »` : requestSaid(h));
/** What is asked, after the session's name. */
const waits = (kind: AttentionItem["kind"], count: number, h?: HandoffInfo) =>
  h?.kind === "message" && count === 1 ? t("overview.waits.message", { to: store.sessionLabel(h.to) }) : t(`overview.waits.${kind}`, { count }, count);

/** Where it is dealt with: a pull request in its tab, the rest where the store says. */
function see(i: AttentionItem) {
  if (i.kind !== "pull" && !mergeOf(i)) return store.openAttention(i.sessionId);
  openPull(i.sessionId);
}
function openPull(session: string) {
  store.select(session);
  useEditor().openPanel("delivery");
}
/** Maalem's question about a green pull request says it all: answered here. What an agent asks is read first, in its conversation. */
const mergeOf = (i: AttentionItem) => ((h) => (h && mergeAsked(h) ? h : undefined))(handoffOf(i));

// ---- the agents
// what a call says it does changes many times a minute: read from the log on a beat, not at every event
const beat = useClock(2000);
const calls = computed(() => {
  void beat.value;
  const logs = toRaw(store.events);
  return new Map(store.wsSessions.filter(atWork).map((s) => [s.id, doing(toRaw(logs[s.id] ?? []), [s.cwd])]));
});
const askedOf = byLog(lastAsked);
const rows = computed(() =>
  sessionTree(railSessions(store.wsSessions)).map(({ session: s, depth }) => {
    const item = store.attention.find((a) => a.sessionId === s.id);
    const events = store.events[s.id] ?? [];
    const unread = store.unreadTurnsOf(s);
    const now = Math.max(beat.value, Date.now());
    const line = sessionLine(s, { ...(item ? { item } : {}), span: store.spanOf(s), unread: 0, now }); // the turns to read have their own place
    const call = item?.kind !== "approval" ? (calls.value.get(s.id) ?? "") : "";
    const parent = depth ? parentOf(s, store.wsSessions) : undefined;
    const asked = parent ? "" : askedOf(s.id, events);
    const changes = store.diffs[s.id] && !s.missing ? countChanges(store.diffs[s.id]!) : undefined;
    return {
      s, depth: Math.min(depth, 3), tone: sessionTone(s, item), unread,
      under: parent ? t("overview.openedBy", { title: parent.title }) : asked ? t("overview.asked", { text: asked }) : "",
      now: call || line, since: call ? line : "", said: sessionSaid(s, item),
      elsewhere: (store.outside[s.id] ?? []).reduce((n, w) => n + w.files, 0), folders: (store.outside[s.id] ?? []).map((w) => w.dir).join("\n"),
      changes, nothing: !!changes && !changes.adds && !changes.dels,
      checks: checksSaid(store.checkStateOf(s)),
      pull: currentPull(s), morePulls: Math.max(0, openPulls(s).length - 1),
    };
  }),
);
/** The column is there once a session has a pull request: most workspaces have none. */
const hasPulls = computed(() => rows.value.some((r) => r.pull));
// the daemon sends a session's changes when they move: ask once for those it has not sent yet
const asked = new Set<string>();
watch(
  () => (store.connected ? rows.value.filter((r) => !store.diffs[r.s.id]).map((r) => r.s.id) : []),
  (ids) => { for (const id of ids) if (!asked.has(id)) { asked.add(id); store.send({ t: "diff", session: id }); } },
  { immediate: true },
);
/** What waits is said above, in its colour, and by the dot: here only the work in progress stands out. */
const nowClass = (tone: string) => (tone === "working" ? "" : "text-muted-foreground");
const CHECK: Record<string, string> = { good: "text-emerald-400", bad: "text-red-400", quiet: "text-muted-foreground" };
const TH = "px-4 py-2 text-left text-xs font-normal text-muted-foreground";
const TD = "truncate px-4 py-2.5 text-[0.8125rem]";
</script>

<template>
  <div class="w-full max-w-[90rem] px-4 pb-10 md:px-5">
    <MissingRepos class="mt-4 md:mt-5" />
    <PageSection class="max-md:mt-4 md:mt-5" :title="t('overview.decide')" :empty="waiting.length || besides.length ? undefined : t('overview.nothing')">
      <div v-for="i in waiting" :key="i.sessionId" class="flex min-h-[3.25rem] items-center gap-2.5 px-4 py-2 max-md:flex-wrap max-md:items-start max-md:py-3">
        <span :class="cn('size-[7px] shrink-0 rounded-full max-md:mt-[7px]', i.kind === 'error' ? TONE_CLASS.error.dot : TONE_CLASS.waiting.dot)" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-[0.84375rem] max-md:line-clamp-3 max-md:basis-[80%] md:truncate" :title="i.ask?.title ?? proposal(i)">
          <b class="font-semibold">{{ i.title }}</b> <template v-if="!mergeOf(i)">{{ waits(i.kind, i.count, handoffOf(i)) }}</template>
          <code v-if="i.ask?.title" class="ml-1 font-mono text-xs">{{ i.ask.title }}</code><span v-else-if="proposal(i)" :class="mergeOf(i) ? '' : 'ml-1 text-muted-foreground'">{{ proposal(i) }}</span>
        </p>
        <span class="flex shrink-0 gap-2 max-md:ml-auto">
          <Button size="sm" variant="outline" @click="see(i)">{{ t("overview.see") }}</Button>
          <RequestAnswer v-if="mergeOf(i)" :request="mergeOf(i)!" />
          <Button v-if="answers(i).reject" size="sm" variant="outline" @click="store.answer(i, answers(i).reject!)">{{ t("attention.reject") }}</Button>
          <Button v-if="answers(i).allow" size="sm" @click="store.answer(i, answers(i).allow!)">{{ t("attention.allow") }}</Button>
        </span>
      </div>
      <div v-for="h in besides" :key="h.id" class="flex min-h-[3.25rem] items-center gap-2.5 px-4 py-2 max-md:flex-wrap max-md:items-start max-md:py-3">
        <span :class="cn('size-[7px] shrink-0 rounded-full max-md:mt-[7px]', TONE_CLASS.waiting.dot)" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-[0.84375rem] max-md:line-clamp-3 max-md:basis-[80%] md:truncate" :title="told(h)"><b class="font-semibold">{{ store.sessions.find((s) => s.id === waitsUnder(h))?.title ?? h.from }}</b> {{ waits("handoff", 1, h) }} <span class="ml-1 text-muted-foreground">{{ told(h) }}</span></p>
        <span class="flex shrink-0 gap-2 max-md:ml-auto"><Button size="sm" variant="outline" @click="store.openHandoff(h)">{{ t("overview.see") }}</Button><RequestAnswer v-if="mergeAsked(h)" :request="h" /></span>
      </div>
    </PageSection>

    <PageSection :title="t('overview.results')" :empty="rows.length ? undefined : t('sessionPicker.none')">
      <template v-if="isMobile">
        <button v-for="r in rows" :key="r.s.id" type="button" class="flex w-full items-start gap-2.5 px-4 py-2.5 text-left active:bg-accent" :style="r.depth ? { paddingLeft: `${1 + r.depth}rem` } : undefined" @click="store.select(r.s.id)">
          <span :class="cn('mt-[7px] size-[7px] shrink-0 rounded-full', TONE_CLASS[r.tone].dot)" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-semibold">{{ r.s.title }}</span>
            <span :class="cn('block truncate text-[0.8125rem]', nowClass(r.tone))">{{ r.now }}</span>
            <span class="mt-0.5 flex flex-wrap gap-x-3 text-xs empty:hidden"><Counts v-if="r.changes && !r.nothing" :adds="r.changes.adds" :dels="r.changes.dels" /><span v-if="r.elsewhere" class="text-amber-300">{{ t("overview.elsewhere", { count: r.elsewhere }, r.elsewhere) }}</span><span v-if="r.unread" class="font-semibold text-sky-400">{{ t("sessionTabs.toReview", { count: r.unread }) }}</span><span v-if="r.checks" :class="CHECK[r.checks.tone]">{{ t("sessionTabs.checksTitle") }} {{ r.checks.text }}</span><span v-if="r.pull" :class="CHECK[pullSaid(r.pull).tone]">#{{ r.pull.number }} {{ pullSaid(r.pull).text }}<template v-if="r.morePulls"> +{{ r.morePulls }}</template></span></span>
          </span>
        </button>
      </template>
      <table v-else-if="rows.length" class="w-full table-fixed border-separate border-spacing-0">
        <thead>
          <tr class="bg-muted/40">
            <th scope="col" :class="cn(TH, 'rounded-tl-xl', hasPulls ? 'w-[28%]' : 'w-[33%]')">{{ t("overview.session") }}</th>
            <th scope="col" :class="TH">{{ t("overview.now") }}</th>
            <th scope="col" :class="cn(TH, hasPulls ? 'w-[15%]' : 'w-[18%]')">{{ t("sessionTabs.code") }}</th>
            <th scope="col" :class="cn(TH, 'w-[11%]')">{{ t("overview.toRead") }}</th>
            <th scope="col" :class="cn(TH, 'w-[13%]', !hasPulls && 'rounded-tr-xl')">{{ t("sessionTabs.checksTitle") }}</th>
            <th v-if="hasPulls" scope="col" :class="cn(TH, 'w-[16%] rounded-tr-xl')">{{ t("sessionTabs.pullRequest") }}</th>
          </tr>
        </thead>
        <tbody class="[&_td]:border-t [&_td]:border-border/80">
          <tr v-for="r in rows" :key="r.s.id" class="group cursor-pointer hover:bg-accent/50" @click="store.select(r.s.id)" @contextmenu="openMenu($event, sessionMenu(r.s, { where: 'list' }))">
            <td :class="TD">
              <div class="flex items-start gap-2.5" :style="r.depth ? { paddingLeft: `${r.depth * 1.375}rem` } : undefined">
                <span :class="cn('mt-[6px] size-[7px] shrink-0 rounded-full', TONE_CLASS[r.tone].dot)" aria-hidden="true" />
                <div class="min-w-0">
                  <!-- the whole line opens the session; its name is what the keyboard reaches -->
                  <button type="button" class="block max-w-full truncate text-left font-semibold outline-none focus-visible:underline" :title="`${r.s.title} · ${r.said}`" @click.stop="store.select(r.s.id)">{{ r.s.title }}</button>
                  <span v-if="r.under" class="block truncate text-xs text-muted-foreground" :title="r.under">{{ r.under }}</span>
                </div>
              </div>
            </td>
            <td :class="TD"><span :class="cn('block truncate', nowClass(r.tone))" :title="r.now">{{ r.now }}</span><span v-if="r.since" class="block truncate text-xs text-muted-foreground">{{ r.since }}</span></td>
            <td :class="TD"><Counts v-if="r.changes && !r.nothing" :adds="r.changes.adds" :dels="r.changes.dels" /><span v-if="r.elsewhere" class="block truncate text-xs text-amber-300" :title="`${t('overview.elsewhereWhat')}\n${r.folders}`">{{ t("overview.elsewhere", { count: r.elsewhere }, r.elsewhere) }}</span></td>
            <td :class="TD"><b v-if="r.unread" class="font-semibold text-sky-400">{{ t("overview.turns", { count: r.unread }, r.unread) }}</b></td>
            <td :class="TD"><span v-if="r.checks" :class="cn('inline-block first-letter:uppercase', CHECK[r.checks.tone])">{{ r.checks.text }}</span></td>
            <td v-if="hasPulls" :class="TD"><button v-if="r.pull" type="button" class="max-w-full truncate hover:underline" :title="r.pull.title ?? r.pull.url" @click.stop="openPull(r.s.id)">#{{ r.pull.number }} <span :class="CHECK[pullSaid(r.pull).tone]">{{ pullSaid(r.pull).text }}</span><span v-if="r.morePulls" class="ml-1.5 text-muted-foreground">+{{ r.morePulls }}</span></button></td>
          </tr>
        </tbody>
      </table>
    </PageSection>
  </div>
</template>
