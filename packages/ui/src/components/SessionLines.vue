<script setup lang="ts">
import { Ellipsis } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { TONE_CLASS, railSessions, sessionSaid, sessionTone } from "@/lib/attention";
import { useClock } from "@/lib/clock";
import { openMenu } from "@/lib/contextmenu";
import { sessionMenu } from "@/lib/sessionmenu";
import { sessionLine } from "@/lib/sessionnow";
import { sessionTree } from "@/lib/sessiontree";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/**
 * The workspace's open sessions, one line each: a dot of the colour of its state, its name, what it is at and since when, the turns to
 * read; sub-sessions under the one that started them. The same list in a desktop's left column and on a phone (`phone`: lines for a
 * finger, with the "⋯" a right click opens elsewhere; nothing is marked as the one shown, since the list covers it).
 */
const props = defineProps<{ phone?: boolean; labelledby?: string; /** Reviewers' sessions too. */ reviewers?: boolean }>();
const emit = defineEmits<{ pick: [id: string] }>();
const store = useMaalem();
const { t } = useI18n();

const clock = useClock(20_000);
const listed = computed(() => (props.reviewers ? store.wsSessions.filter((s) => s.state !== "closed" || s.id === store.selectedId) : railSessions(store.wsSessions, store.selectedId ?? "")));
const sessions = computed(() =>
  sessionTree(listed.value).map(({ session: s, depth }) => {
    const item = store.attention.find((a) => a.sessionId === s.id);
    const unread = store.unreadTurnsOf(s);
    const said = sessionSaid(s, item);
    return {
      session: s, depth: Math.min(depth, 3), tone: sessionTone(s, item), unread,
      line: sessionLine(s, { ...(item ? { item } : {}), span: store.spanOf(s), unread, now: Math.max(clock.value, Date.now()) }),
      state: unread ? `${said}, ${t("sessionHeader.unread", { count: unread }, unread)}` : said,
      current: !props.phone && s.id === store.selectedId && store.view.kind === "session",
    };
  }),
);
const menu = (e: MouseEvent, s: (typeof store.wsSessions)[number]) => openMenu(e, sessionMenu(s, { where: "list" }));
const indent = (depth: number) => (depth ? { paddingLeft: `${(props.phone ? 1 : 0.625) + depth}rem` } : undefined);
</script>

<template>
  <p v-if="!sessions.length" :class="cn('py-1.5 text-[0.8125rem] text-muted-foreground', phone ? 'px-4' : 'px-2.5')">{{ t("sessionPicker.none") }}</p>
  <ul v-else :aria-labelledby="labelledby">
    <li v-for="s in sessions" :key="s.session.id" :class="phone && 'flex items-center'">
      <button
        type="button"
        :class="cn('flex w-full min-w-0 items-start text-left', phone ? 'flex-1 gap-3 py-2.5 pl-4 pr-1 text-[0.9375rem] leading-[1.375rem] active:bg-accent' : 'shrink-0 gap-2.5 rounded-[7px] px-2.5 py-1.5 text-[0.84rem] leading-[1.3125rem] text-sidebar-foreground/85 hover:bg-sidebar-accent/60', s.current && 'bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent')"
        :style="indent(s.depth)"
        :title="`${s.session.title} · ${s.state}`"
        :aria-current="s.current ? 'page' : undefined"
        @click="emit('pick', s.session.id)"
        @contextmenu="menu($event, s.session)"
      >
        <span :class="cn('mt-[0.44rem] size-[7px] shrink-0 rounded-full', TONE_CLASS[s.tone].dot)" aria-hidden="true" />
        <span class="min-w-0 flex-1">
          <span :class="cn('block truncate', s.current && 'font-semibold')"><span v-if="s.depth" class="sr-only">{{ t("palette.subSession") }} </span>{{ s.session.title }}<span class="sr-only"> · {{ s.state }}</span></span>
          <span :class="cn('block truncate text-muted-foreground', phone ? 'text-[0.8125rem] leading-[1.125rem]' : 'text-xs leading-[1.0625rem]')" aria-hidden="true">{{ s.line }}</span>
        </span>
        <span v-if="s.unread" aria-hidden="true" class="shrink-0 text-[0.72rem] font-semibold tabular-nums text-sky-400">{{ s.unread }}</span>
      </button>
      <button v-if="phone" type="button" class="grid size-11 shrink-0 place-items-center text-muted-foreground active:bg-accent" :aria-label="t('sessionPicker.actionsFor', { title: s.session.title })" @click="menu($event, s.session)"><Ellipsis class="size-4" /></button>
    </li>
  </ul>
</template>
