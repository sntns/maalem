import { describe, expect, it } from "vitest";
import type { SocketLike } from "./connection";
import { createDaemonWatch } from "./daemonwatch";

function setup() {
  const sockets: Record<string, SocketLike & { sent: string[]; closed: boolean }> = {};
  const watch = createDaemonWatch({
    socket: (id) =>
      (sockets[id] = {
        readyState: 0, onopen: null, onclose: null, onmessage: null, sent: [], closed: false,
        send(d: string) { this.sent.push(d); },
        close() { this.closed = true; },
      }),
  });
  const open = (id: string) => {
    sockets[id]!.readyState = 1;
    sockets[id]!.onopen?.();
  };
  return { watch, sockets, open };
}

describe("watching other daemons", () => {
  it("asks each daemon only what waits, and keeps it per daemon", () => {
    const { watch, sockets, open } = setup();
    watch.set(["a", "b"]);
    open("a");
    expect(sockets.a!.sent).toEqual([JSON.stringify({ t: "watch" })]);
    sockets.a!.onmessage?.({ data: JSON.stringify({ t: "waiting", sessions: [], handoffs: [], turnEnds: { s: 1 } }) });
    sockets.a!.onmessage?.({ data: JSON.stringify({ t: "me" }) });
    expect(watch.state.value.a?.turnEnds).toEqual({ s: 1 });
    expect(watch.state.value.b).toBeUndefined();
    expect(watch.opened.value.a).toBe(1);
  });

  it("drops the daemon that is gone", () => {
    const { watch, sockets, open } = setup();
    watch.set(["a"]);
    open("a");
    sockets.a!.onmessage?.({ data: JSON.stringify({ t: "waiting", sessions: [], handoffs: [], turnEnds: {} }) });
    watch.set([]);
    expect(sockets.a!.closed).toBe(true);
    expect(watch.state.value).toEqual({});
  });
});
