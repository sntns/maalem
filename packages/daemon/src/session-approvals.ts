import { randomUUID } from "node:crypto";
import type * as acp from "@agentclientprotocol/sdk/unstable";
import { invalid, type ApprovalRule, type PendingAsk, type SessionState } from "@maalem/protocol";
import { decidePermission } from "./permission-policy.js";
import type { Emit } from "./session-emit.js";

const MAX_ASK_TITLE = 300;

/** What the approvals need to know of their session. Read when a request arrives, never kept. */
export interface ApprovalHost {
  emit: Emit;
  state(): SessionState;
  setState(s: SessionState): void;
  /** Does a turn asked for here run? The agent may also ask in one it took by itself. */
  inTurn(): boolean;
  rules(): ApprovalRule[];
  /** The worktrees and the folder the agent runs in: what a rule may apply to. */
  roots(): string[];
  isOwnTool(params: acp.RequestPermissionRequest): boolean;
  /** The mode an option switches the agent to (the provider knows its option ids). */
  optionMode(optionId: string): string | undefined;
}

/** The permission requests of one session: answered by the rules, or waiting for a person. */
export class Approvals {
  private pending = new Map<string, { resolve: (r: acp.RequestPermissionResponse) => void; ask: PendingAsk }>();

  constructor(private host: ApprovalHost) {}

  get size(): number {
    return this.pending.size;
  }
  /** The oldest one waiting, as the summary shows it. */
  get first(): PendingAsk | undefined {
    return this.pending.values().next().value?.ask;
  }

  ask(params: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse> {
    const decision = decidePermission(params, { isOwnTool: this.host.isOwnTool(params), rules: this.host.rules(), roots: this.host.roots(), optionMode: (id) => this.host.optionMode(id) });
    if (decision.kind === "answer") {
      this.host.emit(decision.event, { toolCall: params.toolCall, optionId: decision.optionId, ...(decision.rule ? { rule: decision.rule } : {}) });
      return Promise.resolve({ outcome: { outcome: "selected", optionId: decision.optionId } });
    }
    const id = randomUUID().slice(0, 8);
    return new Promise((resolve) => {
      this.pending.set(id, { resolve, ask: { id, title: (params.toolCall.title ?? "").slice(0, MAX_ASK_TITLE), options: params.options.map((o) => ({ optionId: o.optionId, kind: o.kind, name: o.name })) } });
      this.host.setState("waiting-approval");
      this.host.emit("permission", { id, toolCall: params.toolCall, options: params.options, ...(decision.rule ? { rule: decision.rule } : {}) });
    });
  }

  /**
   * What answering `id` with `optionId` would switch the agent to (undefined: nothing). Throws when the agent did not offer
   * that option: an answer is one of the choices shown, never something a page makes up.
   */
  modeOf(id: string, optionId: string): string | undefined {
    const p = this.pending.get(id);
    if (!p) return undefined; // already answered: resolve does nothing either
    if (!p.ask.options.some((o) => o.optionId === optionId)) throw invalid("the agent did not offer this choice");
    return this.host.optionMode(optionId);
  }

  resolve(id: string, optionId: string | null, by?: string): boolean {
    const p = this.pending.get(id);
    if (!p) return false;
    this.pending.delete(id);
    p.resolve(optionId ? { outcome: { outcome: "selected", optionId } } : { outcome: { outcome: "cancelled" } });
    this.host.emit("permission_resolved", { id, optionId, ...(by ? { by } : {}) });
    if (this.pending.size === 0 && this.host.state() === "waiting-approval") this.host.setState(this.host.inTurn() ? "working" : "idle");
    return true;
  }

  /** The turn is being stopped: every open request is answered "cancelled", as a person would. */
  cancelAll(): void {
    for (const id of [...this.pending.keys()]) this.resolve(id, null);
  }

  /** Answer every open request with "cancelled" (used once the agent is gone or going away). */
  drop(reason: string): void {
    for (const [id, p] of [...this.pending]) {
      this.pending.delete(id);
      p.resolve({ outcome: { outcome: "cancelled" } });
      this.host.emit("permission_resolved", { id, optionId: null, reason });
    }
  }
}
