import type { ClientMessage, HandoffInfo, SessionSummary, SettingValue, TaskInfo, WorkspaceInfo } from "@maalem/protocol";
import { computed, ref, watch, type Ref } from "vue";
import { toast } from "vue-sonner";
import type { createRelay } from "./relay";
import { t } from "@/i18n";
import { ATTENTION_LABEL, attentionItems } from "@/lib/attention";
import { createDaemonWatch } from "@/lib/daemonwatch";
import { closeNotification, notificationsAllowed, notificationsSupported, showNotification, askNativeNotifications, watchNotificationClicks, type NotificationClick } from "@/lib/desktopnotify";
import { createNotifier } from "@/lib/notifier";
import { RtcSocket } from "@/lib/rtcsocket";
import { createSeen } from "@/lib/seen";

/**
 * What waits on the person: the inbox of this workspace, the desktop notifications (every workspace), and what the other daemons
 * of the hosted service are waiting for.
 */
export function createAttention(d: {
  send: (m: ClientMessage) => void;
  relay: ReturnType<typeof createRelay>;
  auth: Ref<string>;
  connected: Ref<boolean>;
  currentDaemon: Ref<string | undefined>;
  sessions: Ref<SessionSummary[]>;
  wsSessions: Ref<SessionSummary[]>;
  handoffs: Ref<HandoffInfo[]>;
  tasks: Ref<TaskInfo[]>;
  workspace: Ref<WorkspaceInfo | undefined>;
  selectedId: Ref<string | null>;
  view: Ref<{ kind: string }>;
  lastTurnEnd: Record<string, number>;
  setting: <T extends SettingValue>(key: string) => T | undefined;
  openWorkspace: (id: string) => void;
  switchDaemon: (id: string, workspace: string, session?: string) => void;
}) {
  const { send, auth, connected, currentDaemon, sessions, wsSessions, handoffs, tasks, workspace, selectedId, view, lastTurnEnd, setting, openWorkspace, switchDaemon } = d;
  const { relay, chosen: chosenDaemon, refreshDaemons } = d.relay;
  // Attention inbox: a view of session state (lib/attention.ts). What the human has looked at is remembered per browser.
  const { seenAt, lastVisit, touchVisit, markSeen } = createSeen(localStorage);
  addEventListener("blur", touchVisit);
  addEventListener("pagehide", touchVisit);
  setInterval(() => document.hasFocus() && touchVisit(), 30_000);
  const attention = computed(() => attentionItems({ sessions: wsSessions.value, handoffs: handoffs.value.filter((h) => !h.taskId || tasks.value.some((t) => t.id === h.taskId)), lastTurnEnd, seenAt: seenAt.value, lastVisit: lastVisit.value }));
  // looking at the session that just finished is looking at it
  watch([() => lastTurnEnd[selectedId.value ?? ""], view], () => {
    if (selectedId.value && view.value.kind === "session" && document.hasFocus()) markSeen(selectedId.value);
  });
  watch(attention, (items) => {
    document.title = `${items.length ? `(${items.length}) ` : ""}${workspace.value ? `${workspace.value.name} — Maalem` : "Maalem"}`;
  });
  // Desktop notification for what newly needs the human, when asked for (user setting) and not already looking at it.
  const notifier = createNotifier();
  watch(connected, () => notifier.quiet());
  // notifications cover every workspace: clicking one goes there
  const everywhere = computed(() => attentionItems({ sessions: sessions.value, handoffs: handoffs.value, lastTurnEnd, seenAt: seenAt.value, lastVisit: lastVisit.value }));
  /** A notification was clicked: the page brings that session forward (App.vue). */
  const notificationOpened = ref<{ session: string }>();
  function onNotification(c: NotificationClick) {
    const elsewhere = c.daemon && c.daemon !== chosenDaemon() ? c.daemon : undefined;
    // answered without going there: the watching connection reaches that daemon
    if (c.permission && c.optionId) {
      const msg = { t: "permission", session: c.session, id: c.permission, optionId: c.optionId } as const;
      if (elsewhere) watching.send(elsewhere, msg);
      else send(msg);
    } else if (elsewhere) switchDaemon(elsewhere, c.workspace ?? "", c.session);
    else {
      if (c.workspace) openWorkspace(c.workspace);
      notificationOpened.value = { session: c.session };
    }
  }
  // Through the hosted service, the other daemons (and the other workspaces of this one) are watched: see lib/daemonwatch.ts
  const watching = createDaemonWatch({
    socket: (id) => new RtcSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/app/ws`, id),
    failed: (_daemon, message) => void toast.error(message),
  });
  watch(
    () => (auth.value === "ready" && relay.value ? relay.value.daemons.filter((d) => d.online).map((d) => d.id).join(" ") : ""),
    (ids) => watching.set(ids ? ids.split(" ") : []),
    { immediate: true },
  );
  /** What waits where the page does not look: other daemons, and the other workspaces of this one. */
  const waitingElsewhere = computed(() =>
    Object.entries(watching.state.value).map(([daemon, w]) => {
      const items = attentionItems({ sessions: w.sessions, handoffs: w.handoffs, lastTurnEnd: w.turnEnds, seenAt: seenAt.value, lastVisit: lastVisit.value });
      const workspaceOf = new Map(w.sessions.map((x) => [x.id, x.workspaceId]));
      return { daemon, items: items.map((i) => ({ ...i, workspaceId: workspaceOf.get(i.sessionId) })) };
    }),
  );
  /** The page shows these itself (its own list and notifications). */
  const onScreen = (daemon: string, workspaceId?: string) => daemon === currentDaemon.value && workspaceId === workspace.value?.id;
  const elsewhereCount = (daemon: string, workspaceId: string) => (onScreen(daemon, workspaceId) ? 0 : (waitingElsewhere.value.find((x) => x.daemon === daemon)?.items.filter((i) => i.workspaceId === workspaceId).length ?? 0));
  const remoteNotifiers = new Map<string, ReturnType<typeof createNotifier>>();
  const notifierOf = (daemon: string) => remoteNotifiers.get(daemon) ?? remoteNotifiers.set(daemon, createNotifier()).get(daemon)!;
  watch(watching.opened, (now, before) => {
    for (const id of Object.keys(now)) if (now[id] !== before?.[id]) notifierOf(id).quiet();
  });
  let remoteAsking = new Set<string>();
  watch(waitingElsewhere, (all) => {
    const enabled = setting<boolean>("ui.notifications") === true;
    const supported = notificationsSupported();
    const asked = new Set(all.flatMap((x) => x.items.filter((i) => i.kind === "approval").map((i) => i.sessionId)));
    for (const id of remoteAsking) if (!asked.has(id)) void closeNotification(id);
    remoteAsking = asked;
    const names = { allow: t("attention.allow"), reject: t("attention.reject") };
    for (const { daemon, items } of all) {
      // all of them go through the notifier: one that leaves the screen later is not news then
      const show = notifierOf(daemon).pick(items, { enabled, focused: false, selectedId: null, supported }) as typeof items;
      const news = show.filter((i) => !onScreen(daemon, i.workspaceId));
      if (!news.length) continue;
      const name = relay.value?.daemons.find((d) => d.id === daemon)?.name ?? "";
      void notificationsAllowed().then((ok) => {
        if (ok) for (const i of news) void showNotification(`Maalem · ${name} — ${i.title}`, i, ATTENTION_LABEL[i.kind], names, onNotification, { daemon, workspace: i.workspaceId });
      });
    }
  });
  if (typeof document !== "undefined") {
    setInterval(() => document.visibilityState === "visible" && watching.checkAlive(), 20_000);
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && watching.checkAlive());
  }
  // the list says which daemons are there, and what their workspaces are
  setInterval(() => auth.value === "ready" && relay.value && document.visibilityState === "visible" && void refreshDaemons(), 30_000);
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (e) => {
      const m = e.data as ({ t?: string } & NotificationClick) | undefined;
      if (m?.t === "notification") onNotification(m);
    });
  }
  watchNotificationClicks(onNotification);
  watch(() => setting<boolean>("ui.notifications"), (on) => on && askNativeNotifications(), { immediate: true });
  let asking = new Set<string>();
  watch(everywhere, (items) => {
    const now = new Set(items.filter((i) => i.kind === "approval").map((i) => i.sessionId));
    for (const id of asking) if (!now.has(id)) void closeNotification(id);
    asking = now;
  });
  watch(everywhere, (items) => {
    const supported = notificationsSupported();
    const show = notifier.pick(items, { enabled: setting<boolean>("ui.notifications") === true, focused: document.visibilityState === "visible" && document.hasFocus(), selectedId: selectedId.value, supported });
    if (!show.length) return;
    const names = { allow: t("attention.allow"), reject: t("attention.reject") };
    void notificationsAllowed().then((ok) => {
      if (ok) for (const i of show) void showNotification(`Maalem — ${i.title}`, i, ATTENTION_LABEL[i.kind], names, onNotification);
    });
  });
  return { attention, everywhere, markSeen, notificationOpened, elsewhereCount };
}
