import { describe, expect, test } from "bun:test";
import { DaemonLinks, type LinkRequest, type LinkServer } from "./daemon-links.js";

const ice = () => ({ stun: [], relayFallback: false });

/** Two daemons whose signalling goes straight from one to the other, as the service forwards it. */
function pair(serve: LinkServer, timeoutMs = 10_000) {
  const sent: unknown[] = [];
  const a: DaemonLinks = new DaemonLinks({ ice, timeoutMs, serve: async () => ({}), send: (_to, link, data) => (sent.push(data), b.receive({ id: "A", name: "laptop" }, link, data)) });
  const b: DaemonLinks = new DaemonLinks({ ice, timeoutMs, serve, send: (_to, link, data) => a.receive({ id: "B", name: "server" }, link, data) });
  return { a, b, sent };
}

describe("DaemonLinks", () => {
  test("a request is served over a direct connection; the service only sees the descriptions", async () => {
    const seen: { from: string; req: LinkRequest }[] = [];
    const { a, sent } = pair(async (from, req) => (seen.push({ from: from.id, req }), { ok: true, id: "h1" }));
    const text = "secret words ".repeat(1500); // more than one piece of the channel
    const answer = await a.request("B", { op: "message", from: { session: "s1", title: "Front" }, to: "s2", text });
    expect(answer).toEqual({ ok: true, id: "h1" });
    expect(seen).toEqual([{ from: "A", req: { op: "message", from: { session: "s1", title: "Front" }, to: "s2", text, linked: false, hop: 1, sent: 0 } }]);
    expect(JSON.stringify(sent)).not.toContain("secret words");
  }, 20_000);

  test("a refusal reaches the caller, and an operation that does not exist is not served", async () => {
    let served = 0;
    const { a } = pair(async () => {
      served++;
      throw new Error("this machine does not take messages");
    });
    await expect(a.request("B", { op: "sessions" })).rejects.toThrow("does not take messages");
    await expect(a.request("B", { op: "shell" } as unknown as LinkRequest)).rejects.toThrow("does not understand");
    expect(served).toBe(1);
  }, 30_000);

  test("an offline daemon and a silent one fail instead of hanging", async () => {
    let link = "";
    const a = new DaemonLinks({ ice, timeoutMs: 300, serve: async () => ({}), send: (_to, l) => void (link = l) });
    const offline = a.request("B", { op: "sessions" });
    while (!link) await Bun.sleep(5);
    a.gone(link);
    await expect(offline).rejects.toThrow("offline");
    await expect(a.request("B", { op: "sessions" })).rejects.toThrow("did not answer");
  }, 20_000);

  test("the connection is kept: the service is only asked to set it up once, until it has been idle", async () => {
    let offers = 0;
    let down = false;
    const a: DaemonLinks = new DaemonLinks({ ice, idleMs: 1500, serve: async () => ({}), send: (_to, link, data) => { if (down) return; offers++; b.receive({ id: "A", name: "laptop" }, link, data); } });
    const b: DaemonLinks = new DaemonLinks({ ice, serve: async (_from, req) => ({ op: req.op }), send: (_to, link, data) => a.receive({ id: "B", name: "server" }, link, data) });
    expect(await a.request("B", { op: "sessions" })).toEqual({ op: "sessions" });
    down = true;
    expect(await Promise.all([a.request("B", { op: "sessions" }), a.request("B", { op: "sessions" })])).toHaveLength(2);
    expect(a.connected("B")).toBe(true);
    expect(offers).toBe(1);
    await Bun.sleep(2000);
    expect(a.connected("B")).toBe(false);
    down = false;
    await a.request("B", { op: "sessions" });
    expect(offers).toBe(2);
    a.end();
    b.end();
  }, 30_000);
});
