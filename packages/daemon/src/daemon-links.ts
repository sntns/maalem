import { randomUUID } from "node:crypto";
import { LINK_KINDS, Reassembler, chunkMessage, type IceConfig, type SiblingDaemon } from "@maalem/protocol";
import { RTCPeerConnection, type RTCDataChannel } from "werift";
import { z } from "zod";

/**
 * The direct connection between two daemons of one account, used to pass messages between their sessions. The service only
 * forwards the two signalling messages that set it up (each description is sent once it holds all its candidates); what is asked
 * and answered goes over the data channel, never through the service. The connection is kept for the next requests, so the
 * service is not needed again, not even to be up, until it has been idle for a while. Each side asks on the connection it
 * opened itself. The other daemon gets these few operations and nothing else: it is not a page and is never attached as one.
 */
export const LINK_CHANNEL = "maalem-link";
export const LINK_TIMEOUT_MS = 15_000;
/** A connection nothing was asked on for this long is closed. */
export const LINK_IDLE_MS = 10 * 60_000;
/** However busy, it is set up again after this: a daemon removed from the account while the service was out of reach goes with it. */
const LINK_MAX_AGE_MS = 8 * 3_600_000;
/** Connections of other daemons served at once (one each), and requests answered at once on one of them. */
const MAX_SERVING = 8;
const MAX_IN_FLIGHT = 8;

const id = z.string().min(1).max(100);
export const linkRequest = z.discriminatedUnion("op", [
  /** The sessions that can be written to. */
  z.object({ op: z.literal("sessions") }),
  /**
   * A message to one of them. It waits for a person there, except between two linked sessions: `linked` is the sender's side
   * saying so (its link and its setting allow it), `hop` and `sent` feed the loop and fan-out guards.
   */
  z.object({
    op: z.literal("message"), from: z.object({ session: id, title: z.string().max(200) }), to: id, text: z.string().min(1).max(20_000),
    linked: z.boolean().default(false), hop: z.number().int().min(0).max(1_000_000).default(1), sent: z.number().int().min(0).max(1_000_000).default(0),
  }),
  /** A person linked (or unlinked) a session of theirs, `session`, with one of this machine, `to`: the link is kept on both. */
  z.object({ op: z.literal("link"), session: id, to: id, kind: z.enum(LINK_KINDS), remove: z.boolean() }),
  /** What the person decided about a message this daemon sent. */
  z.object({ op: z.literal("decided"), id, session: id, to: id, approve: z.boolean(), reason: z.string().max(2000).optional() }),
]);
export type LinkRequest = z.input<typeof linkRequest>;

export interface LinkSender {
  id: string;
  name: string;
}
export interface RemoteSession {
  id: string;
  title: string;
  repos: string[];
  workspace?: string;
  state: string;
}

/** What the coordination needs of the other daemons; `request` rejects with a readable message. */
export interface RemoteDaemons {
  siblings(): SiblingDaemon[];
  request(daemon: string, req: LinkRequest): Promise<Record<string, unknown>>;
}
export type LinkServer = (from: LinkSender, req: LinkRequest) => Promise<Record<string, unknown>>;

const signal = z.object({ kind: z.enum(["offer", "answer"]), sdp: z.string().min(1).max(100_000) });

export interface DaemonLinksDeps {
  ice(): IceConfig;
  send(to: string, link: string, data: unknown): void;
  serve: LinkServer;
  timeoutMs?: number;
  idleMs?: number;
}

const iceServers = (ice: IceConfig) => [
  ...(ice.stun.length ? [{ urls: ice.stun }] : []),
  ...(ice.turn ?? []).map((t) => ({ urls: t.urls, username: t.username, credential: t.credential })),
];

function sendWhole(ch: RTCDataChannel, value: unknown) {
  for (const piece of chunkMessage(JSON.stringify(value), 1)) ch.send(piece);
}

/** Calls `done` with each whole message of the channel, parsed (`undefined` when it is not JSON). */
function onWhole(ch: RTCDataChannel, done: (value: unknown) => void) {
  const parts = new Reassembler();
  ch.onMessage.subscribe((data) => {
    const whole = parts.push(typeof data === "string" ? data : Buffer.from(data).toString("utf8"));
    if (whole === undefined) return;
    let value: unknown;
    try {
      value = JSON.parse(whole);
    } catch {
      value = undefined;
    }
    done(value);
  });
}

interface Waiter {
  resolve(answer: Record<string, unknown>): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

interface Link {
  daemon: string;
  linkId: string;
  pc: RTCPeerConnection;
  /** The channel, once open. */
  channel?: RTCDataChannel;
  /** Caller's side: the answer of the other daemon, the channel being open, and what waits for an answer. */
  answer?: (sdp: string) => void;
  opened?: Promise<RTCDataChannel>;
  waiting: Map<number, Waiter>;
  idle(): void;
  close(error?: string): void;
}

const closedError = "the connection to the other daemon closed";

export class DaemonLinks {
  /** The connections this daemon opened, one per other daemon. */
  private out = new Map<string, Link>();
  /** The ones the other daemons opened. */
  private in = new Map<string, Link>();
  private asked = 0;
  constructor(private readonly d: DaemonLinksDeps) {}

  private open(into: Map<string, Link>, daemon: string, linkId: string, idleMs: number): Link {
    const pc = new RTCPeerConnection({ iceServers: iceServers(this.d.ice()) });
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const age = setTimeout(() => link.close("the connection to the other daemon is renewed"), LINK_MAX_AGE_MS);
    const link: Link = {
      daemon,
      linkId,
      pc,
      waiting: new Map(),
      idle: () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => (link.waiting.size ? link.idle() : link.close()), idleMs);
      },
      close: (error) => {
        if (into.get(daemon) !== link) return;
        into.delete(daemon);
        clearTimeout(quiet);
        clearTimeout(age);
        for (const w of link.waiting.values()) {
          clearTimeout(w.timer);
          w.reject(new Error(error ?? closedError));
        }
        link.waiting.clear();
        void pc.close();
      },
    };
    into.set(daemon, link);
    link.idle();
    return link;
  }

  /** Is there a connection to this daemon that can be used without the service? */
  connected(daemon: string): boolean {
    return !!this.out.get(daemon)?.channel;
  }

  async request(daemon: string, req: LinkRequest): Promise<Record<string, unknown>> {
    const reused = this.connected(daemon);
    try {
      return await this.ask(daemon, req);
    } catch (e) {
      // a kept connection may have died unnoticed: what only reads is asked again, on a new one
      if (!reused || req.op !== "sessions" || this.out.has(daemon)) throw e;
      return this.ask(daemon, req);
    }
  }

  private async ask(daemon: string, req: LinkRequest): Promise<Record<string, unknown>> {
    const link = this.out.get(daemon) ?? this.dial(daemon);
    const n = ++this.asked;
    const answered = new Promise<Record<string, unknown>>((resolve, reject) => {
      // no answer in time: the connection is not to be trusted any more
      const timer = setTimeout(() => link.close("the other daemon did not answer in time"), this.d.timeoutMs ?? LINK_TIMEOUT_MS);
      link.waiting.set(n, { resolve, reject, timer });
    });
    link.idle();
    void link.opened!.then((ch) => link.waiting.has(n) && sendWhole(ch, { n, req })).catch(() => link.close("the direct connection failed"));
    return answered;
  }

  private dial(daemon: string): Link {
    const link = this.open(this.out, daemon, randomUUID(), this.d.idleMs ?? LINK_IDLE_MS);
    const channel = link.pc.createDataChannel(LINK_CHANNEL);
    onWhole(channel, (value) => {
      const v = value as { n?: unknown; res?: Record<string, unknown> } | undefined;
      const w = typeof v?.n === "number" ? link.waiting.get(v.n) : undefined;
      if (!w) return;
      link.waiting.delete(v!.n as number);
      clearTimeout(w.timer);
      link.idle();
      const res = v!.res;
      if (!res || typeof res !== "object") w.reject(new Error("the other daemon sent an answer that cannot be read"));
      else if (typeof res.error === "string") w.reject(new Error(res.error));
      else w.resolve(res);
    });
    link.opened = new Promise((resolve) => {
      channel.stateChanged.subscribe((s) => {
        if (s === "open") {
          link.channel = channel;
          resolve(channel);
        } else if (s === "closed" || s === "closing") link.close();
      });
    });
    link.pc.connectionStateChange.subscribe((s) => (s === "failed" || s === "closed" || s === "disconnected") && link.close());
    link.answer = (sdp) => void link.pc.setRemoteDescription({ type: "answer", sdp }).catch(() => link.close("the direct connection failed"));
    void (async () => {
      await link.pc.setLocalDescription(await link.pc.createOffer());
      this.d.send(daemon, link.linkId, { kind: "offer", sdp: link.pc.localDescription!.sdp });
    })().catch(() => link.close("the direct connection failed"));
    return link;
  }

  /** A signalling message the service forwarded from another daemon of the account. */
  receive(from: LinkSender, linkId: string, data: unknown): void {
    const parsed = signal.safeParse(data);
    if (!parsed.success) return;
    if (parsed.data.kind === "answer") {
      const link = this.out.get(from.id);
      if (link?.linkId === linkId) link.answer?.(parsed.data.sdp);
      return;
    }
    // a new offer of a daemon replaces its previous connection (it restarted, or gave up on it)
    this.in.get(from.id)?.close();
    if (this.in.size >= MAX_SERVING) return;
    // a little longer than the caller keeps it: the side that asks is the one that lets go
    const link = this.open(this.in, from.id, linkId, (this.d.idleMs ?? LINK_IDLE_MS) + 60_000);
    let serving = 0;
    link.pc.onDataChannel.subscribe((ch) => {
      if (ch.label !== LINK_CHANNEL) return ch.close();
      link.channel = ch;
      onWhole(ch, (value) => {
        const v = value as { n?: unknown; req?: unknown } | undefined;
        if (typeof v?.n !== "number" || serving >= MAX_IN_FLIGHT) return link.close();
        serving++;
        link.idle();
        void this.answerRequest(ch, from, v.n, v.req).finally(() => serving--);
      });
      ch.stateChanged.subscribe((s) => (s === "closed" || s === "closing") && link.close());
    });
    link.pc.connectionStateChange.subscribe((s) => (s === "failed" || s === "closed" || s === "disconnected") && link.close());
    void (async () => {
      await link.pc.setRemoteDescription({ type: "offer", sdp: parsed.data.sdp });
      await link.pc.setLocalDescription(await link.pc.createAnswer());
      this.d.send(from.id, linkId, { kind: "answer", sdp: link.pc.localDescription!.sdp });
    })().catch(() => link.close());
  }

  private async answerRequest(ch: RTCDataChannel, from: LinkSender, n: number, value: unknown): Promise<void> {
    const req = linkRequest.safeParse(value);
    let res: Record<string, unknown>;
    try {
      res = req.success ? await this.d.serve(from, req.data) : { error: "this daemon does not understand the request" };
    } catch (e) {
      res = { error: e instanceof Error ? e.message : "the other daemon could not do it" };
    }
    try {
      sendWhole(ch, { n, res });
    } catch {
      /* the other side already left */
    }
  }

  /** The service says the daemon this link was for is not reachable. */
  gone(linkId: string): void {
    for (const link of this.out.values()) if (link.linkId === linkId) link.close("the other daemon is offline");
  }

  /** Close the connections with one daemon: it left the account, or came back after being away (it may have restarted). */
  drop(daemon: string): void {
    this.out.get(daemon)?.close();
    this.in.get(daemon)?.close();
  }

  /** This daemon leaves the account, or stops. */
  end(): void {
    for (const link of [...this.out.values(), ...this.in.values()]) link.close(closedError);
  }
}
