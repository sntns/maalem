import { Reassembler, RTC_CHANNEL, chunkMessage, rtcSignal, type IceConfig, type RtcSignal } from "@maalem/protocol";
import { RTCPeerConnection, type RTCDataChannel } from "werift";
import { PeerSocket } from "./peer-socket.js";

/** The daemon's end of the direct connection with one page: answers its offer, then serves the page over the data channel. */
export interface RtcPeerDeps {
  ice: IceConfig;
  /** `relay` only uses TURN candidates (tests that must prove the TURN path); the default tries every path. */
  policy?: "all" | "relay";
  /** Send a signalling message to the page (through the service, which only forwards it). */
  signal(data: RtcSignal): void;
  /** The channel is open: hand the page's socket to the daemon's connection handler. */
  attach(sock: PeerSocket): void;
  /** The connection ended before or after it opened. */
  closed(): void;
  /** Tests make it small. */
  disconnectGraceMs?: number;
}

const iceServers = (ice: IceConfig) => [
  ...(ice.stun.length ? [{ urls: ice.stun }] : []),
  ...(ice.turn ?? []).map((t) => ({ urls: t.urls, username: t.username, credential: t.credential })),
];

/** The kind of an ICE candidate, never its address: what a failed connection is told by. */
export const candidateKind = (candidate: string) => `${/ typ (\w+)/.exec(candidate)?.[1] ?? "?"}${/\.local /.test(candidate) ? "(mdns)" : ""}/${/ tcp /i.test(candidate) ? "tcp" : "udp"}`;
const tally = (kinds: string[]) => Object.entries(kinds.reduce<Record<string, number>>((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {})).map(([k, n]) => `${k}×${n}`).join(" ") || "none";

/** Where the encryption stopped and by which kinds of candidates the packets go (read from werift's internals, so defensively). */
function transportState(pc: RTCPeerConnection): string {
  try {
    const dtls = pc.dtlsTransports?.[0];
    const pair = dtls?.iceTransport?.connection?.nominated;
    return `dtls ${dtls?.state ?? "?"} as ${dtls?.role ?? "?"}; pair ${pair ? `${pair.localCandidate?.type}>${pair.remoteCandidate?.type} sent ${pair.packetsSent} received ${pair.packetsReceived}` : "none"}`;
  } catch {
    return "transport unknown";
  }
}

/** How long a connection may take to open before it is given up: a loaded machine or a slow path takes a while. Longer than the page waits. */
export const RTC_OPEN_TIMEOUT_MS = 120_000;

/** How long a connection that stopped answering has to come back before it is closed. */
export const RTC_DISCONNECT_GRACE_MS = 60_000;

/**
 * Ends a connection that is lost for good. `disconnected` is passing (checks went unanswered for a moment, as on a loaded machine) and
 * WebRTC comes back from it by itself, so it only counts once it has lasted.
 */
export function endWhenLost(pc: RTCPeerConnection, end: () => void, graceMs = RTC_DISCONNECT_GRACE_MS): void {
  let lost: ReturnType<typeof setTimeout> | undefined;
  pc.connectionStateChange.subscribe((s) => {
    clearTimeout(lost);
    if (s === "failed" || s === "closed") end();
    else if (s === "disconnected") lost = setTimeout(end, graceMs);
  });
}

export class DaemonRtcPeer {
  private pc: RTCPeerConnection;
  private open = false;
  private ended = false;
  private remoteSet = false;
  private early: RtcSignal[] = [];
  private timer: ReturnType<typeof setTimeout>;
  private seq = 0;
  private readonly since = Date.now();
  private theirs: string[] = [];
  private ours: string[] = [];

  constructor(private readonly d: RtcPeerDeps) {
    this.pc = new RTCPeerConnection({ iceServers: iceServers(d.ice), ...(d.policy ? { iceTransportPolicy: d.policy } : {}) });
    this.pc.onIceCandidate.subscribe((c) => c && this.ours.push(candidateKind(c.candidate)));
    this.pc.onIceCandidate.subscribe((c) => d.signal({ kind: "candidate", candidate: c ? { candidate: c.candidate, sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null } : null }));
    this.pc.onDataChannel.subscribe((ch) => (ch.label === RTC_CHANNEL ? this.serve(ch) : ch.close()));
    endWhenLost(this.pc, () => this.end(), d.disconnectGraceMs);
    this.timer = setTimeout(() => !this.open && this.end(), RTC_OPEN_TIMEOUT_MS);
  }

  /** Whether the page already talks to the daemon over the channel (signalling is then no longer needed). */
  get connected(): boolean {
    return this.open;
  }

  /** A signalling message from the page. Anything malformed is ignored. */
  async signal(raw: unknown): Promise<void> {
    const parsed = rtcSignal.safeParse(raw);
    if (!parsed.success || this.ended) return;
    const m = parsed.data;
    try {
      if (m.kind === "offer") {
        await this.pc.setRemoteDescription({ type: "offer", sdp: m.sdp });
        this.remoteSet = true;
        for (const line of m.sdp.split("\n")) if (line.startsWith("a=candidate:")) this.theirs.push(candidateKind(line));
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.d.signal({ kind: "answer", sdp: this.pc.localDescription!.sdp });
        for (const c of this.early.splice(0)) await this.signal(c);
      } else if (m.kind === "candidate") {
        // candidates can arrive before the offer: keep them until there is a remote description
        if (!this.remoteSet) return void this.early.push(m);
        if (m.candidate) this.theirs.push(candidateKind(m.candidate.candidate));
        if (m.candidate) await this.pc.addIceCandidate({ candidate: m.candidate.candidate, sdpMid: m.candidate.sdpMid ?? undefined, sdpMLineIndex: m.candidate.sdpMLineIndex ?? undefined });
      }
    } catch (e) {
      console.warn(`maalem: WebRTC signalling failed: ${e instanceof Error ? e.message : e}`);
      this.end();
    }
  }

  private serve(ch: RTCDataChannel) {
    const asPage = new Reassembler();
    const sock = new PeerSocket(
      (text) => {
        for (const piece of chunkMessage(text, ++this.seq)) {
          try {
            ch.send(piece);
          } catch {
            return;
          }
        }
      },
      (code, reason) => {
        // the page learns why through a control message (a channel close carries no code)
        try {
          ch.send(`!close:${code}:${reason}`);
        } catch {
          /* already closed */
        }
        setTimeout(() => this.end(), 200);
      },
    );
    ch.onMessage.subscribe((data) => {
      const text = typeof data === "string" ? data : Buffer.from(data).toString("utf8");
      const whole = asPage.push(text);
      if (whole !== undefined) sock.emit("message", Buffer.from(whole));
    });
    ch.stateChanged.subscribe((s) => {
      if (s === "closed" || s === "closing") {
        sock.gone();
        this.end();
      }
    });
    const opened = () => {
      if (this.open || this.ended) return;
      this.open = true;
      clearTimeout(this.timer);
      this.d.attach(sock);
    };
    if (ch.readyState === "open") opened();
    else ch.stateChanged.subscribe((s) => s === "open" && opened());
  }

  end(): void {
    if (this.ended) return;
    this.ended = true;
    if (!this.open) console.warn(`maalem: ${new Date().toISOString()} a direct connection did not open after ${Math.round((Date.now() - this.since) / 1000)} s (ice ${this.pc.iceConnectionState}, connection ${this.pc.connectionState}; ${transportState(this.pc)}; page's candidates: ${tally(this.theirs)}; ours: ${tally(this.ours)})`);
    clearTimeout(this.timer);
    void this.pc.close().catch(() => {});
    this.d.closed();
  }
}
