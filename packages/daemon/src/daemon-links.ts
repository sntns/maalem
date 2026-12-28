import { randomUUID } from "node:crypto";
import { LINK_KINDS, Reassembler, chunkMessage, type IceConfig, type SiblingDaemon } from "@maalem/protocol";
import { RTCPeerConnection, type RTCDataChannel } from "werift";
import { z } from "zod";

/**
 * The direct connection between two daemons of one account, used to pass messages between their sessions. One connection per
 * request: offer, one question, one answer, closed. The service only forwards the two signalling messages (each description is
 * sent once it holds all its candidates); what is asked and answered goes over the data channel, never through the service.
 * The other daemon gets these few operations and nothing else: it is not a page and is never attached as one.
 */
export const LINK_CHANNEL = "maalem-link";
export const LINK_TIMEOUT_MS = 15_000;
/** Requests from other daemons served at once: each one holds a peer connection. */
const MAX_SERVING = 8;

const id = z.string().min(1).max(100);
export const linkRequest = z.discriminatedUnion("op", [
  /** The sessions that can be written to. */
  z.object({ op: z.literal("sessions") }),
  /** Propose a message to one of them: it waits for a person there. */
  z.object({ op: z.literal("message"), from: z.object({ session: id, title: z.string().max(200) }), to: id, text: z.string().min(1).max(20_000) }),
  /** A person linked (or unlinked) a session of theirs, `session`, with one of this machine, `to`: the link is kept on both. */
  z.object({ op: z.literal("link"), session: id, to: id, kind: z.enum(LINK_KINDS), remove: z.boolean() }),
  /** What the person decided about a message this daemon sent. */
  z.object({ op: z.literal("decided"), id, session: id, to: id, approve: z.boolean(), reason: z.string().max(2000).optional() }),
]);
export type LinkRequest = z.infer<typeof linkRequest>;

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
}

const iceServers = (ice: IceConfig) => [
  ...(ice.stun.length ? [{ urls: ice.stun }] : []),
  ...(ice.turn ?? []).map((t) => ({ urls: t.urls, username: t.username, credential: t.credential })),
];

function sendWhole(ch: RTCDataChannel, value: unknown) {
  for (const piece of chunkMessage(JSON.stringify(value), 1)) ch.send(piece);
}

/** Calls `done` once with the first whole message of the channel, parsed. */
function onWhole(ch: RTCDataChannel, done: (value: unknown) => void) {
  const parts = new Reassembler();
  let got = false;
  ch.onMessage.subscribe((data) => {
    if (got) return;
    const whole = parts.push(typeof data === "string" ? data : Buffer.from(data).toString("utf8"));
    if (whole === undefined) return;
    got = true;
    try {
      done(JSON.parse(whole));
    } catch {
      done(undefined);
    }
  });
}

interface Link {
  daemon: string;
  pc: RTCPeerConnection;
  /** Caller's side: the answer of the other daemon. */
  answer?: (sdp: string) => void;
  close(error?: string): void;
}

export class DaemonLinks {
  private links = new Map<string, Link>();
  private serving = 0;
  constructor(private readonly d: DaemonLinksDeps) {}

  private open(key: string, daemon: string, onClose: (error?: string) => void): Link {
    const pc = new RTCPeerConnection({ iceServers: iceServers(this.d.ice()) });
    const timer = setTimeout(() => link.close("the other daemon did not answer in time"), this.d.timeoutMs ?? LINK_TIMEOUT_MS);
    const link: Link = {
      daemon,
      pc,
      close: (error) => {
        if (this.links.get(key) !== link) return;
        this.links.delete(key);
        clearTimeout(timer);
        onClose(error);
        void pc.close();
      },
    };
    this.links.set(key, link);
    return link;
  }

  request(daemon: string, req: LinkRequest): Promise<Record<string, unknown>> {
    const linkId = randomUUID();
    return new Promise((resolve, reject) => {
      let result: Record<string, unknown> | undefined;
      const link = this.open(`out:${linkId}`, daemon, (error) => (result ? resolve(result) : reject(new Error(error ?? "the connection to the other daemon closed"))));
      const channel = link.pc.createDataChannel(LINK_CHANNEL);
      onWhole(channel, (value) => {
        const v = value as { error?: unknown } | undefined;
        if (!v || typeof v !== "object") return link.close("the other daemon sent an answer that cannot be read");
        if (typeof v.error === "string") return link.close(v.error);
        result = v as Record<string, unknown>;
        link.close();
      });
      channel.stateChanged.subscribe((s) => s === "open" && sendWhole(channel, req));
      link.answer = (sdp) => void link.pc.setRemoteDescription({ type: "answer", sdp }).catch(() => link.close("the direct connection failed"));
      void (async () => {
        await link.pc.setLocalDescription(await link.pc.createOffer());
        this.d.send(daemon, linkId, { kind: "offer", sdp: link.pc.localDescription!.sdp });
      })().catch(() => link.close("the direct connection failed"));
    });
  }

  /** A signalling message the service forwarded from another daemon of the account. */
  receive(from: LinkSender, linkId: string, data: unknown): void {
    const parsed = signal.safeParse(data);
    if (!parsed.success) return;
    if (parsed.data.kind === "answer") {
      const link = this.links.get(`out:${linkId}`);
      if (link?.daemon === from.id) link.answer?.(parsed.data.sdp);
      return;
    }
    const key = `in:${from.id}:${linkId}`;
    if (this.links.has(key) || this.serving >= MAX_SERVING) return;
    this.serving++;
    const link = this.open(key, from.id, () => this.serving--);
    link.pc.onDataChannel.subscribe((ch) => {
      if (ch.label !== LINK_CHANNEL) return ch.close();
      onWhole(ch, (value) => void this.answerRequest(ch, from, value));
      ch.stateChanged.subscribe((s) => (s === "closed" || s === "closing") && link.close());
    });
    link.pc.connectionStateChange.subscribe((s) => (s === "failed" || s === "closed" || s === "disconnected") && link.close());
    void (async () => {
      await link.pc.setRemoteDescription({ type: "offer", sdp: parsed.data.sdp });
      await link.pc.setLocalDescription(await link.pc.createAnswer());
      this.d.send(from.id, linkId, { kind: "answer", sdp: link.pc.localDescription!.sdp });
    })().catch(() => link.close());
  }

  private async answerRequest(ch: RTCDataChannel, from: LinkSender, value: unknown): Promise<void> {
    const req = linkRequest.safeParse(value);
    let answer: Record<string, unknown>;
    try {
      answer = req.success ? await this.d.serve(from, req.data) : { error: "this daemon does not understand the request" };
    } catch (e) {
      answer = { error: e instanceof Error ? e.message : "the other daemon could not do it" };
    }
    try {
      sendWhole(ch, answer);
    } catch {
      /* the other side already left */
    }
  }

  /** The service says the daemon this link was for is not reachable. */
  gone(linkId: string): void {
    this.links.get(`out:${linkId}`)?.close("the other daemon is offline");
  }

  end(): void {
    for (const link of [...this.links.values()]) link.close("the link to the hosted service closed");
  }
}
