import { framed, showDaemon } from "@/lib/frames";
import { PROTOCOL_VERSION, isServerMessage, type RelayUserInfo, type ServerMessage, type ClientMessage, type UserInfo } from "@maalem/protocol";
import { computed, ref, type Ref } from "vue";
import type { createRelay } from "./relay";
import { t } from "@/i18n";
import { beforeLeaving } from "@/lib/backstack";
import { isTyping, judgeBuild, shouldReloadForProtocol } from "@/lib/buildcheck";
import { Connection, PROBE_EVERY_MS, type LinkHealth } from "@/lib/connection";
import { writePlace } from "@/lib/place";
import { routeOfAddress, type Route } from "@/lib/route";
import type { createRpc } from "@/lib/rpc";
import { RtcSocket } from "@/lib/rtcsocket";
import { adoptDaemonUi, PIN_CACHE, pinDaemonUi, releasePin, type DaemonFile } from "@/lib/uiadopt";

/**
 * The way to the daemon: signing in, the socket (or the WebRTC channel through the hosted service), which daemon is on screen,
 * and keeping the page's build the one the daemon goes with.
 */
export function createLink(d: {
  rpc: ReturnType<typeof createRpc>;
  relay: ReturnType<typeof createRelay>;
  auth: Ref<"checking" | "anonymous" | "daemons" | "ready">;
  connected: Ref<boolean>;
  me: Ref<UserInfo | undefined>;
  previewOrigin: Ref<string | undefined>;
  onMessage: (m: ServerMessage) => void;
  /** The socket just opened: say which workspace is shown. */
  onOpen: () => void;
  /** The socket dropped: what was asked of it will not come. */
  onLost: () => void;
  openWorkspace: (id: string) => void;
  createWorkspace: (name: string) => void;
}) {
  const { rpc, auth, connected, me, previewOrigin, onMessage, openWorkspace, createWorkspace } = d;
  const { relay, init: initRelayList, choose: rememberDaemon, leave: forgetDaemon, chosen: chosenDaemon, refreshDaemons } = d.relay;
  /** The page is up but its server does not answer yet. */
  const unreachable = ref(false);
  const loginError = ref("");
  let conn: Connection | undefined;
  /** Set when the daemon speaks another protocol version than this page: the page cannot work until it is reloaded. */
  const incompatible = ref<{ server: number; client: number } | undefined>();
  function onIncompatible(server: number, client: number) {
    incompatible.value = { server: server, client: client };
    // a newer page build is probably on the server: fetch it, once a minute at most (a loop would hammer a daemon that is simply older)
    const last = Number(sessionStorage.getItem("maalem.incompatibleReload") ?? 0);
    if (shouldReloadForProtocol({ lastReloadAt: last, now: Date.now(), typing: isTyping() })) {
      sessionStorage.setItem("maalem.incompatibleReload", String(Date.now()));
      // an adopted build would be served again: the reload is to get another one
      void (chosenDaemon() ? caches.open(PIN_CACHE).then((c) => c.delete("/pin")) : Promise.resolve()).finally(() => location.reload());
    }
  }
  function send(msg: ClientMessage) {
    conn?.send(msg);
  }
  /** A file of the daemon's UI build, over the channel (what the hosted service's page runs when it adopts the daemon's interface). */
  function fetchUiFile(path: string): Promise<DaemonFile | undefined> {
    return rpc
      .expect<{ found?: boolean; mime?: string; data?: string } | undefined>(`ui:${path}`, 20_000, undefined, () => send({ t: "ui_file", path }))
      .then((m) => (m?.found && m.data && m.mime ? { mime: m.mime, data: Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0)) } : undefined));
  }
  /**
   * Run the interface that matches the daemon, not the service's own: see lib/uiadopt.ts. Waits while the person is typing (asked again
   * within a minute); a daemon too old to give its build gets the service's interface back.
   */
  async function adoptUi() {
    // nothing to compare without the daemon at the other end; asked again once the connection is back
    if (!connected.value) return;
    if (isTyping() && document.visibilityState === "visible") return;
    const env = {
      caches,
      worker: async () => {
        await navigator.serviceWorker.register("/ui-sw.js");
        await navigator.serviceWorker.ready;
      },
      reload: () => location.reload(),
      storage: sessionStorage,
      framed: !!framed,
    };
    const mine = document.querySelector('script[type="module"][src]')?.getAttribute("src") ?? undefined;
    const daemon = chosenDaemon();
    const result = await adoptDaemonUi({ mine, daemon, fetchFile: fetchUiFile, env });
    if (result === "unsupported" && connected.value && !framed) await releasePin(env, daemon);
  }
  // the service worker that serves an adopted build asks an open page to fetch the assets that were not cached at adoption
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (e) => {
      const m = e.data as { t?: string; path?: string } | undefined;
      const port = e.ports[0];
      if (m?.t !== "ui-need" || !m.path || !port) return;
      if (!chosenDaemon() || !connected.value) return port.postMessage(undefined);
      void fetchUiFile(m.path).then((f) => port.postMessage(f));
    });
  }
  /** A newer UI build on the server (a release, a rebuild): reload this page so it never runs against a daemon it does not match. Waits while the person has typed something. */
  async function reloadIfNewBuild() {
    if (chosenDaemon()) return adoptUi(); // through the hosted service: the build to run is the daemon's, not the service's
    if (relay.value) return; // on the service's list of daemons: a page that adopted a daemon's build would otherwise reload every minute against the service's
    const theirs = (await fetch("/api/version", { cache: "no-store" }).then((r) => (r.ok ? r.json() : undefined), () => undefined)) as { ui?: string; protocol?: number } | undefined;
    const verdict = judgeBuild({ mine: document.querySelector('script[type="module"][src]')?.getAttribute("src"), theirs, clientProtocol: PROTOCOL_VERSION, typing: isTyping(), visible: document.visibilityState === "visible" });
    if (typeof verdict === "object") incompatible.value = verdict.incompatible;
    else if (verdict === "reload") location.reload();
    // "wait": the person is typing; asked again within a minute
  }
  /** How the page reaches its daemon, and the name to show for it; nothing for the machine's own daemon (nothing is said of it). */
  const route = ref<Route>();
  const remoteName = ref("");
  const viaRelayService = ref(false);
  /** The daemon is not on this machine: through the hosted service, or at an address that is not loopback. */
  const isRemote = computed(() => viaRelayService.value || (route.value !== undefined && route.value.kind !== "local"));
  let rtc: RtcSocket | undefined;
  let routeTimer: ReturnType<typeof setInterval> | undefined;
  async function refreshRoute() {
    route.value = rtc ? await rtc.route() : routeOfAddress(location);
  }
  function connect() {
    const viaDaemon = chosenDaemon();
    rtc = undefined;
    route.value = undefined; // the path of the daemon left, if any, says nothing of this one
    viaRelayService.value = !!viaDaemon;
    currentDaemon.value = viaDaemon;
    remoteName.value = (viaDaemon && relay.value?.daemons.find((d) => d.id === viaDaemon)?.name) || location.host;
    conn ??= new Connection({
      url: () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${viaDaemon ? "/app/ws" : "/ws"}`,
      ...(viaDaemon ? { makeSocket: (u: string) => (rtc = new RtcSocket(u, viaDaemon)) } : {}),
      onConnected: (v) => {
        connected.value = v;
        if (!v) d.onLost();
      },
      onOpen: () => {
        void refreshRoute();
        // the path can change under a live connection (a relay replaced by a direct one): look again from time to time
        routeTimer ??= setInterval(() => void refreshRoute(), 15_000);
        void reloadIfNewBuild();
        d.onOpen();
      },
      onMessage: (msg) => {
        if (!isServerMessage(msg)) return void console.warn("maalem: ignored a message of an unknown type", (msg as { t?: unknown } | null)?.t);
        onMessage(msg);
      },
      onClosed: async ({ code, opened }) => {
        // 4401 = our token was revoked or rotated; a socket that never opened may be a refused login.
        if (code === 4401 || !opened) {
          const alive = await fetch("/api/me").then((r) => r.ok, () => true);
          if (!alive) {
            if (relay.value) return void (location.href = "/auth/github"), false; // the service's cookie expired: sign in with GitHub again
            auth.value = "anonymous";
            me.value = undefined;
            return false;
          }
        }
        return true;
      },
    });
    conn.connect();
  }

  // A tab put to sleep (or a laptop that slept) keeps a socket that looks open but is dead (see Connection.checkAlive).
  const checkAlive = () => auth.value === "ready" && conn?.checkAlive();
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && checkAlive());
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void reloadIfNewBuild());
    setInterval(() => void reloadIfNewBuild(), 60_000);
    window.addEventListener("online", checkAlive);
    window.addEventListener("pageshow", checkAlive);
    setInterval(() => document.visibilityState === "visible" && checkAlive(), 20_000);
    let probed = 0;
    let downSince: number | undefined;
    setInterval(() => {
      if (document.visibilityState !== "visible" || auth.value !== "ready" || !conn) return void ((downSince = undefined), conn?.forgetProbe());
      if (Date.now() - probed >= PROBE_EVERY_MS) ((probed = Date.now()), conn.probe());
      let health = conn.health();
      // a socket replaced at once is not worth a word
      if (health.state === "offline") {
        downSince ??= Date.now();
        if (Date.now() - downSince < 1500) health = { state: "ok" };
      } else downSince = undefined;
      if (JSON.stringify(health) !== JSON.stringify(linkHealth.value)) linkHealth.value = health;
    }, 1000);
  }

  /** Asked for by the person: dial now rather than at the next try, and read again which of their machines are there. */
  function retryConnection() {
    if (relay.value) void refreshDaemons();
    conn?.checkAlive();
  }

  async function login(token: string): Promise<boolean> {
    loginError.value = "";
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => undefined);
    if (!r?.ok) {
      loginError.value = r?.status === 429 ? t("store.tooManyAttempts") : t("store.invalidToken");
      return false;
    }
    await start();
    return true;
  }
  /** Open a daemon, in one of its workspaces if the person picked one. */
  function chooseDaemon(id: string, workspace?: string) {
    rememberDaemon(id);
    if (workspace) openWorkspace(workspace);
    conn?.close();
    conn = undefined;
    auth.value = "ready";
    connect();
  }
  /** Whether what is on screen is late: the connection lags or is lost. */
  const linkHealth = ref<LinkHealth>({ state: "ok" });
  /** The daemon on screen, when the page goes through the hosted service. */
  const currentDaemon = ref<string>();
  /**
   * Another daemon's workspace, picked in the workspace menu. The page starts over: nothing it holds (sessions, logs,
   * open files) belongs to the other daemon.
   */
  function switchDaemon(id: string, workspace: string, session?: string) {
    for (const storage of [sessionStorage, localStorage]) {
      if (workspace) storage.setItem("maalem.workspace", workspace);
      else storage.removeItem("maalem.workspace");
    }
    writePlace(session ? { session, detail: true } : {}, sessionStorage, localStorage, session ? workspace : undefined);
    // a phone or a browser without the list of daemons (opened directly) has nothing to keep alive: it loads the page again
    if (relay.value && showDaemon(id, workspace, session, { own: () => currentDaemon.value, leave: leaveDaemon })) {
      // the one to come back to after the app was closed, without changing which daemon this page is on
      localStorage.setItem("maalem.relayDaemon", id);
      return;
    }
    rememberDaemon(id);
    const url = new URL(location.href);
    if (workspace) url.searchParams.set("w", workspace);
    else url.searchParams.delete("w");
    url.searchParams.set("d", id);
    const go = () => beforeLeaving(() => location.replace(url));
    // that daemon's interface, when it is kept here, is served by this load instead of a second one (no Cache Storage over plain HTTP)
    if (typeof caches === "undefined") go();
    else void pinDaemonUi({ caches }, id).catch(() => {}).then(go);
  }
  /** A workspace asked for on another daemon: kept while the page switches to it. */
  const PENDING_WORKSPACE = "maalem.newWorkspace";
  /** Creates a workspace on the daemon on screen or, through the hosted service, on another one (the page goes there). */
  function createWorkspaceOn(daemon: string | undefined, name: string) {
    if (!daemon || daemon === currentDaemon.value) return createWorkspace(name);
    sessionStorage.setItem(PENDING_WORKSPACE, JSON.stringify({ daemon, name }));
    switchDaemon(daemon, "");
  }
  function createPendingWorkspace() {
    const kept = sessionStorage.getItem(PENDING_WORKSPACE);
    if (!kept) return;
    const { daemon, name } = JSON.parse(kept) as { daemon: string; name: string };
    if (daemon !== chosenDaemon()) return;
    sessionStorage.removeItem(PENDING_WORKSPACE);
    createWorkspace(name);
  }
  /** Back to the list of daemons. */
  function leaveDaemon() {
    if (framed) return framed.host.home();
    forgetDaemon();
    const url = new URL(location.href);
    url.searchParams.delete("d"); // else the next reload would go back to it
    history.replaceState(history.state, "", url);
    conn?.close();
    conn = undefined;
    connected.value = false;
    d.onLost();
    me.value = undefined;
    auth.value = "daemons";
    void refreshDaemons();
  }
  async function initRelay(user: RelayUserInfo) {
    // a window opened on another daemon's workspace names it in its address
    const asked = new URLSearchParams(location.search).get("d") ?? undefined;
    const again = await initRelayList(user, () => auth.value === "daemons", asked);
    if (again) chooseDaemon(again);
    else auth.value = "daemons";
  }
  async function logout() {
    if (relay.value) {
      conn?.close();
      await fetch("/auth/logout", { method: "POST" }).catch(() => {});
      forgetDaemon();
      return void (framed ? window.top! : window).location.assign("/");
    }
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    conn?.close();
    conn = undefined;
    me.value = undefined;
    auth.value = "anonymous";
  }
  async function start() {
    if (conn && (conn.state === "open" || conn.state === "connecting")) return; // already connected: the cookie was refreshed, the socket stays
    auth.value = "ready";
    connect();
  }
  async function init() {
    // No network is not "signed out": ask again until the server answers, instead of showing the sign-in page
    let answer: Response | undefined;
    while (!(answer = await fetch("/api/me").then((r) => (r.status < 500 ? r : undefined), () => undefined))) {
      unreachable.value = true;
      await new Promise((r) => setTimeout(r, 2000));
    }
    unreachable.value = false;
    // served by the hosted service: the person is already signed in there, and picks a daemon
    const asked = (answer.ok ? await answer.json() : undefined) as { relay?: boolean; user?: RelayUserInfo; preview?: string } | undefined;
    previewOrigin.value = asked?.relay ? asked.preview : undefined;
    if (asked?.relay && asked.user) return initRelay(asked.user);
    // A link printed by the daemon carries the token in the fragment: use it, then remove it from the address bar and history.
    const frag = new URLSearchParams(location.hash.slice(1)).get("token");
    if (frag) {
      history.replaceState(history.state, "", location.pathname + location.search);
      if (await login(frag)) return;
    }
    const ok = frag ? await fetch("/api/me").then((r) => r.ok, () => false) : answer.ok;
    if (ok) await start();
    else auth.value = "anonymous";
  }
  return { send, onIncompatible, incompatible, unreachable, loginError, login, logout, init, chooseDaemon, switchDaemon, createWorkspaceOn, createPendingWorkspace, leaveDaemon, retryConnection, currentDaemon, route, remoteName, isRemote, linkHealth };
}
