import type { ClientMessage, HandoffInfo, SessionSummary } from "@maalem/protocol";
import { ref, shallowRef } from "vue";
import { Connection, type SocketLike } from "./connection";

/** What a watched daemon says waits (the `waiting` message). */
export interface Waiting {
  sessions: SessionSummary[];
  handoffs: HandoffInfo[];
  turnEnds: Record<string, number>;
}

/**
 * One small connection (`watch`) to each daemon of the hosted service, so that the page hears what waits on the person
 * on the machines and workspaces it does not show. Nothing but that travels on them.
 */
export function createDaemonWatch(d: { socket: (daemon: string) => SocketLike; retryMs?: number; failed?: (daemon: string, message: string) => void }) {
  const links = new Map<string, Connection>();
  const state = shallowRef<Record<string, Waiting>>({});
  /** Grows at each (re)connection of a daemon: what comes then was already waiting, it is not news. */
  const opened = ref<Record<string, number>>({});

  function forget(id: string) {
    links.get(id)?.close();
    links.delete(id);
    const { [id]: _, ...rest } = state.value;
    state.value = rest;
  }

  function open(id: string) {
    const link: Connection = new Connection({
      url: () => "",
      makeSocket: () => d.socket(id),
      retryMs: d.retryMs ?? 30_000,
      onOpen: () => {
        opened.value = { ...opened.value, [id]: (opened.value[id] ?? 0) + 1 };
        link.send({ t: "watch" } satisfies ClientMessage);
      },
      onMessage: (msg) => {
        const m = msg as { t?: string } & Waiting;
        // a daemon too old to be watched answers with an error: ignored, like anything else
        // an answer given through this connection was refused (the "cannot watch" of an old daemon is not one)
        const e = msg as { t?: string; message?: string; code?: string };
        if (e?.t === "error" && e.code === "forbidden" && e.message) d.failed?.(id, e.message);
        if (m?.t === "waiting") state.value = { ...state.value, [id]: { sessions: m.sessions, handoffs: m.handoffs, turnEnds: m.turnEnds } };
      },
      // revoked: nothing to retry
      onClosed: ({ code }) => code !== 4401,
    });
    links.set(id, link);
    link.connect();
  }

  return {
    state,
    opened,
    /** The daemons to watch: connections are opened and closed to match. */
    set(ids: string[]): void {
      for (const id of [...links.keys()]) if (!ids.includes(id)) forget(id);
      for (const id of ids) if (!links.has(id)) open(id);
    },
    send(daemon: string, msg: ClientMessage): void {
      links.get(daemon)?.send(msg);
    },
    checkAlive(): void {
      for (const l of links.values()) l.checkAlive();
    },
  };
}
