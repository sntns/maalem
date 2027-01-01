<script setup lang="ts">
import { OVERRIDE_REASON_MIN, type DeliveryItem } from "@maalem/protocol";
import { describeGate, prBody } from "@/lib/protocolText";
import { ArrowDown, ArrowUp, GitMerge, History, GitPullRequest, RefreshCw, Upload } from "@lucide/vue";
import { computed, onActivated, onDeactivated, onMounted, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import CiIcon from "./CiIcon.vue";
import CiRun from "./CiRun.vue";
import RequestAnswer from "./RequestAnswer.vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { currentPull, pullMark, pullSaid } from "@/lib/pullrequests";
import { mergeAsked, requestSaid } from "@/lib/requests";
import { TAB_TONE } from "@/lib/sessionviews";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** A task's sessions in landing order, or (`session`) one session, in its Pull request tab: a card per repository. `taskTitle` seeds the messages. */
const props = defineProps<{ taskId?: string; session?: string; taskTitle: string }>();
const { t } = useI18n();
const store = useMaalem();
const items = computed(() => (props.session ? store.sessionDelivery[props.session] : store.delivery[props.taskId!]) ?? []);
/** The pull requests of the session shown, the last one first: those its agent opened in a shell too. */
const pulls = computed(() => [...(store.sessions.find((s) => s.id === props.session)?.pullRequests ?? [])].reverse());
/** The one shown with what its forge runs: the person's choice, else the one that says where the session is. A line like the others when its forge does not tell. */
const chosen = ref("");
const untold = ref(new Set<string>());
const current = computed(() => pulls.value.find((p) => p.url === chosen.value) ?? currentPull(store.sessions.find((s) => s.id === props.session)));
const live = computed(() => ((p) => (p && !untold.value.has(p.url) && (p.url === chosen.value || (p.state === "open" && p.ci !== "none")) ? p : undefined))(current.value));
/** One alone is only a line when nothing is shown of it above. */
const listed = computed(() => (pulls.value.length > 1 || !live.value ? pulls.value : []));
watch(() => props.session, () => (chosen.value = ""));
/** Maalem's questions about this session's pull requests. */
const asked = computed(() => store.pendingHandoffs.filter((h) => h.from === props.session && mergeAsked(h)));
const stuck = computed(() => pulls.value.find((p) => p.stopped));
const sessionIds = computed(() => [...new Set(items.value.map((i) => i.session))]);
const key = (i: DeliveryItem) => `${i.session}/${i.mount}`;
const form = reactive<Record<string, { message: string; title: string; body: string; ignoreOrder: boolean; open: string; override: string }>>({});
const f = (i: DeliveryItem) =>
  (form[key(i)] ??= { message: "", title: props.taskTitle, body: "", ignoreOrder: false, open: "", override: "" });

const refresh = () => (props.session ? store.inspectSessionDelivery(props.session) : store.inspectDelivery(props.taskId!));
onMounted(refresh);
// kept alive in the pane: nothing is asked while it is hidden (git runs for each answer), what happened meanwhile is read when it comes back
let hidden = false;
onDeactivated(() => (hidden = true));
onActivated(() => {
  if (hidden) refresh();
  hidden = false;
});
const refreshShown = () => { if (!hidden) refresh(); };
watch(() => [props.taskId, props.session], refreshShown);
// the diff of a running session moves under our feet: re-read when a session changes state
watch(() => store.sessions.map((s) => `${s.id}:${s.state}:${s.ownTurn ?? ""}`).join(), refreshShown);

function move(sid: string, by: number) {
  const ids = [...sessionIds.value];
  const i = ids.indexOf(sid);
  const j = i + by;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  store.setTaskOrder(props.taskId!, ids);
}
const title = (sid: string) => store.sessionLabel(sid);
const STATE = { open: "delivery.stateOpen", pushed: "delivery.statePushed", pr: "delivery.statePr", merged: "delivery.stateMerged" } as const;

const overrideOf = (i: DeliveryItem) => (f(i).override.trim() ? { override: f(i).override.trim() } : {});
/** A red gate stops everyone but an admin who says why. */
const held = (i: DeliveryItem) => !!gate(i) && (!store.isAdmin || f(i).override.trim().length < OVERRIDE_REASON_MIN);
function commit(i: DeliveryItem) {
  store.deliver({ t: "delivery_commit", session: i.session, mount: i.mount, message: f(i).message });
  f(i).open = "";
}
const push = (i: DeliveryItem) => store.deliver({ t: "delivery_push", session: i.session, mount: i.mount, remote: i.remote ?? i.remotes[0] });
function pr(i: DeliveryItem) {
  store.deliver({ t: "delivery_pr", session: i.session, mount: i.mount, title: f(i).title, body: f(i).body, ignoreOrder: f(i).ignoreOrder || undefined, ...overrideOf(i) });
  f(i).open = "";
}
function merge(i: DeliveryItem) {
  store.deliver({ t: "delivery_merge", session: i.session, mount: i.mount, message: f(i).message || `Merge ${i.branch}`, ignoreOrder: f(i).ignoreOrder || undefined, ...overrideOf(i) });
  f(i).open = "";
}
/** What the workspace's checks say about merging this item (null when they are not required or all green). */
const gate = (i: DeliveryItem) => {
  if (!store.requireChecks) return null;
  const g = store.gateFor(i.session, i.mount);
  return g.ok ? null : describeGate(g);
};
/** Fills the pull request description from what the session's log says happened. */
function fillBody(i: DeliveryItem) {
  const task = store.taskOf(store.sessions.find((s) => s.id === i.session)?.taskId);
  f(i).body = prBody({ title: props.taskTitle, description: task?.description, sessions: [{ title: store.sessionLabel(i.session), events: store.events[i.session] ?? [] }] }, (id) => store.userName(id));
}
const toggle = (i: DeliveryItem, what: string) => {
  const x = f(i);
  x.open = x.open === what ? "" : what;
  if (what === "commit" && !x.message) x.message = props.taskTitle;
};
</script>

<template>
  <section class="flex flex-col gap-3">
    <div v-for="h in asked" :key="h.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-3 text-[0.84375rem]">
      <p class="min-w-0 flex-1 basis-60">{{ requestSaid(h) }}</p>
      <RequestAnswer :request="h" />
    </div>
    <p v-if="session && stuck" class="rounded-xl border bg-card px-4 py-3 text-[0.84375rem] text-amber-300">{{ t(`requests.stopped.${stuck.stopped}`, { number: stuck.number }) }}</p>
    <!-- several: the list, then what the forge runs for the one chosen -->
    <ul v-if="listed.length" class="divide-y overflow-hidden rounded-xl border bg-card">
      <li v-for="p in listed" :key="p.url">
        <component :is="untold.has(p.url) ? 'a' : 'button'" v-bind="untold.has(p.url) ? { href: p.url, target: '_blank', rel: 'noopener noreferrer' } : { type: 'button', 'aria-pressed': p === live }" :class="cn('flex min-h-11 w-full items-center gap-2.5 px-4 py-2 text-left text-[0.8125rem] hover:bg-accent/50', p === live && pulls.length > 1 && 'bg-accent')" :title="p.url" @click="untold.has(p.url) || (chosen = p.url)">
          <CiIcon v-if="pullMark(p)" :state="pullMark(p)!" /><GitMerge v-else-if="p.state === 'merged'" class="size-4 shrink-0 text-muted-foreground" /><GitPullRequest v-else class="size-4 shrink-0 text-muted-foreground" />
          <b class="shrink-0 font-semibold">#{{ p.number }}</b>
          <span class="min-w-0 flex-1 truncate">{{ p.title ?? p.url.replace(/^https:\/\//, "") }}</span>
          <span :class="cn('shrink-0 first-letter:uppercase', p.state === 'open' ? TAB_TONE[pullSaid(p).tone] : 'text-muted-foreground')">{{ pullSaid(p).text }}</span>
        </component>
      </li>
    </ul>
    <CiRun v-if="session && live" :key="live.url" :class="cn('mb-3', listed.length && 'mt-2')" :target="{ session, url: live.url }" :session="session" @untold="untold = new Set([...untold, live.url])" />
    <div v-if="!session" class="flex items-center gap-2">
      <h3 class="text-sm font-medium">{{ t("delivery.title") }}</h3>
      <Button size="icon" variant="ghost" class="ml-auto size-7" :title="t('delivery.reread')" @click="refresh"><RefreshCw class="size-3.5" /></Button>
    </div>
    <p v-if="!session" class="text-xs text-muted-foreground">{{ t("delivery.help") }}</p>
    <p v-if="!items.length" class="rounded border border-dashed p-3 text-xs text-muted-foreground">{{ t("delivery.noMounts") }}</p>

    <div v-for="sid in sessionIds" :key="sid" :class="session ? 'flex flex-col gap-3' : 'rounded-lg border'">
      <div v-if="!session" class="flex items-center gap-2 border-b px-3 py-2 text-sm">
        <span class="font-mono text-xs text-muted-foreground">#{{ (items.find((i) => i.session === sid)?.rank ?? 0) + 1 }}</span>
        <span class="min-w-0 truncate font-medium">{{ title(sid) }}</span>
        <div class="ml-auto flex">
          <Button size="icon" variant="ghost" class="size-7" :title="t('delivery.earlier')" :disabled="sessionIds[0] === sid" @click="move(sid, -1)"><ArrowUp class="size-3.5" /></Button>
          <Button size="icon" variant="ghost" class="size-7" :title="t('delivery.later')" :disabled="sessionIds.at(-1) === sid" @click="move(sid, 1)"><ArrowDown class="size-3.5" /></Button>
        </div>
      </div>

      <div v-for="i in items.filter((x) => x.session === sid)" :key="key(i)" :class="cn('flex flex-col gap-2', session ? 'rounded-xl border bg-card p-4' : 'border-b p-3 last:border-b-0')">
        <div class="relative flex flex-wrap items-center gap-2 pr-8 text-sm">
          <Button v-if="session && i === items[0]" size="icon" variant="ghost" class="absolute -right-2 -top-1.5 size-7 text-muted-foreground" :title="t('delivery.reread')" :aria-label="t('delivery.reread')" @click="refresh"><RefreshCw class="size-3.5" /></Button>
          <span class="font-medium">{{ i.mount }}</span>
          <code class="rounded bg-muted px-1 text-xs">{{ i.branch }}</code>
          <span class="text-xs text-muted-foreground">→ {{ i.target || "?" }}</span>
          <Badge v-if="!session || i.state !== 'open'" :variant="i.state === 'open' ? 'outline' : 'secondary'" class="text-[0.625rem]">{{ t(STATE[i.state]) }}</Badge>
          <Badge v-if="i.mergeable === 'conflict'" variant="destructive" class="text-[0.625rem]">{{ t("delivery.conflict", { target: i.target }) }}</Badge>
          <span :class="cn('text-xs text-muted-foreground', session ? 'basis-full' : 'ml-auto')">
            {{ [i.dirty && t("delivery.dirtyFiles", { count: i.changedFiles }, i.changedFiles), i.ahead && t("delivery.commits", { count: i.ahead }, i.ahead)].filter(Boolean).join(" · ") || t("delivery.clean") }}
          </span>
        </div>

        <p v-if="i.blockedBy.length" class="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-300">
          {{ t("delivery.mustLandAfter", { sessions: [...new Set(i.blockedBy.map((b) => title(b.session)))].join(", ") }) }}
          <label class="ml-2 inline-flex cursor-pointer items-center gap-1"><input v-model="f(i).ignoreOrder" type="checkbox" class="accent-primary" /> {{ t("delivery.ignoreOrder") }}</label>
        </p>
        <p v-if="i.busy" class="text-xs text-sky-300">{{ t("delivery.busy") }}</p>
        <a v-if="i.prUrl && !pulls.some((p) => p.url === i.prUrl)" :href="i.prUrl" target="_blank" rel="noopener noreferrer" class="flex items-center gap-1 text-xs text-sky-300 underline"><GitPullRequest class="size-3.5" /> {{ i.prUrl }}</a>
        <p v-if="i.mergedInto" class="flex items-center gap-1 text-xs text-emerald-300"><GitMerge class="size-3.5" /> {{ t("delivery.mergedInto", { target: i.mergedInto }) }}</p>

        <div v-if="i.state !== 'merged'" class="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" :disabled="i.busy || !i.dirty" @click="toggle(i, 'commit')">{{ t("delivery.commitButton") }}</Button>
          <Button size="sm" variant="outline" :disabled="i.busy || i.dirty || !i.ahead || !i.remotes.length || i.state === 'pr'" :title="i.remotes.length ? '' : t('delivery.noRemote')" @click="push(i)">
            <Upload class="size-3.5" /> Push {{ i.remotes[0] ?? "" }}
          </Button>
          <Button size="sm" variant="outline" :disabled="i.busy || i.state !== 'pushed'" @click="toggle(i, 'pr')"><GitPullRequest class="size-3.5" /> {{ t("delivery.pullRequest") }}</Button>
          <Button size="sm" variant="outline" :disabled="i.busy || i.dirty || !i.ahead || i.mergeable === 'conflict' || !!i.mergeBlocked" :title="i.mergeBlocked ?? ''" @click="toggle(i, 'merge')">
            <GitMerge class="size-3.5" /> {{ t("delivery.localMerge") }}
          </Button>
        </div>
        <p v-if="i.mergeBlocked && i.ahead && !i.dirty" class="text-xs text-muted-foreground">{{ t("delivery.mergeImpossible", { reason: i.mergeBlocked }) }}</p>

        <div v-if="f(i).open === 'commit'" class="flex flex-col gap-2">
          <p class="text-xs text-muted-foreground">{{ t("delivery.commitHelp", { branch: i.branch }) }}</p>
          <Textarea v-model="f(i).message" rows="2" :placeholder="t('delivery.commitMessage')" class="text-xs" />
          <Button size="sm" class="self-start" :disabled="!f(i).message.trim()" @click="commit(i)">{{ t("delivery.commitAction") }}</Button>
        </div>
        <div v-if="f(i).open === 'pr'" class="flex flex-col gap-2">
          <Input v-model="f(i).title" :placeholder="t('delivery.prTitle')" class="h-8 text-xs" />
          <Textarea v-model="f(i).body" rows="4" :placeholder="t('delivery.prBody')" class="text-xs" />
          <Button size="sm" variant="outline" class="self-start" :title="t('delivery.fillTitle')" @click="fillBody(i)"><History class="size-3.5" /> {{ t("delivery.fill") }}</Button>
          <p v-if="gate(i)" class="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">{{ t("delivery.gateRed", { gate: gate(i) }) }}</p>
          <Input v-if="gate(i) && store.isAdmin" v-model="f(i).override" :placeholder="t('delivery.overrideReason')" class="h-8 text-xs" />
          <p v-else-if="gate(i)" class="text-xs text-muted-foreground">{{ t("delivery.adminOnlyOverride") }}</p>
          <Button size="sm" class="self-start" :disabled="!f(i).title.trim() || held(i)" @click="pr(i)">{{ t("delivery.openPr", { target: i.target }) }}</Button>
        </div>
        <div v-if="f(i).open === 'merge'" class="flex flex-col gap-2">
          <p class="text-xs text-muted-foreground"><i18n-t keypath="delivery.mergeHelp" scope="global"><template #branch>{{ i.branch }}</template><template #target>{{ i.target }}</template><template #source><em>{{ t("delivery.mergeHelpSource") }}</em></template></i18n-t></p>
          <Input v-model="f(i).message" :placeholder="`Merge ${i.branch}`" class="h-8 text-xs" />
          <p v-if="gate(i)" class="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">{{ t("delivery.gateRed", { gate: gate(i) }) }}</p>
          <Input v-if="gate(i) && store.isAdmin" v-model="f(i).override" :placeholder="t('delivery.overrideReason')" class="h-8 text-xs" />
          <p v-else-if="gate(i)" class="text-xs text-muted-foreground">{{ t("delivery.adminOnlyOverride") }}</p>
          <Button size="sm" :class="cn('self-start')" :disabled="held(i)" @click="merge(i)">{{ gate(i) ? t("delivery.mergeAnyway", { target: i.target }) : t("delivery.merge", { target: i.target }) }}</Button>
        </div>
      </div>
    </div>
  </section>
</template>
