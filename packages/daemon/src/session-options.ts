import type * as acp from "@agentclientprotocol/sdk/unstable";
import type { AgentLink } from "./agent-link.js";
import { errMsg, type Emit } from "./session-emit.js";

export interface OptionsHost {
  emit: Emit;
  /** The running agent and its own session id, once both are there. */
  agent(): { link: AgentLink; sessionId: string } | undefined;
  /** Saves what was chosen with the session (not for one being deleted). */
  save(chosen: Record<string, string | boolean>): void;
  defaultMode(): string | undefined;
}

/** Model, effort, permission mode… of one session: what was chosen, and giving it to the agent. */
export class AgentOptions {
  /** By config id: saved with the session, so a resumed agent gets it back. */
  private chosen: Record<string, string | boolean> = {};
  /** While the agent session is being opened, what it reports are its defaults: they must not replace what was chosen. */
  restoring = false;
  /** Changes asked during a turn that the agent refused then, by config id (kept in memory: a daemon restart forgets them). */
  readonly pending = new Map<string, string | boolean>();

  constructor(private host: OptionsHost, saved: string | null | undefined) {
    try {
      this.chosen = saved ? (JSON.parse(saved) as Record<string, string | boolean>) : {};
    } catch {
      this.chosen = {};
    }
  }

  remember(configId: string, value: string | boolean): void {
    if (this.chosen[configId] === value) return;
    this.chosen[configId] = value;
    this.host.save(this.chosen);
  }

  /** The agent changes its mode on its own too (a plan approved, "allow all edits"): that choice is kept as well. */
  rememberAgentMode(update: unknown): void {
    if (this.restoring) return;
    const u = update as { sessionUpdate?: string; currentModeId?: unknown; configOptions?: unknown };
    const mode =
      u.sessionUpdate === "current_mode_update" ? u.currentModeId
      : u.sessionUpdate === "config_option_update" && Array.isArray(u.configOptions) ? (u.configOptions as { id: string; currentValue?: unknown }[]).find((o) => o.id === "mode")?.currentValue
      : undefined;
    if (typeof mode === "string") this.remember("mode", mode);
  }

  /** Puts back what was chosen for this session where the agent starts with something else. The model goes first. */
  async restore(reported: unknown): Promise<void> {
    const current = new Map((Array.isArray(reported) ? (reported as { id: string; currentValue?: unknown }[]) : []).map((o) => [o.id, o.currentValue]));
    const order = (id: string) => (id === "model" ? 0 : id === "mode" ? 2 : 1);
    for (const [id, value] of Object.entries(this.chosen).sort(([a], [b]) => order(a) - order(b))) {
      // an option the agent no longer lists is left alone; `mode` is set again even when already right, to tell the page
      if (!current.has(id) || (current.get(id) === value && id !== "mode")) continue;
      await this.apply(id, value).catch((err) => this.host.emit("error", { message: `could not restore "${id}": ${errMsg(err)}` }));
    }
  }

  /** The adapter may start permissive (Claude's is "auto"). Maalem is about control: default to manual. */
  async applyMode(modes: acp.SessionModeState | null | undefined): Promise<void> {
    const chosen = typeof this.chosen.mode === "string" ? this.chosen.mode : undefined;
    const wanted = chosen ?? this.host.defaultMode() ?? process.env.MAALEM_MODE ?? "default";
    const available = modes?.availableModes?.map((m) => m.id) ?? [];
    let mode = modes?.currentModeId;
    if (mode !== wanted && available.includes(wanted)) {
      const agent = this.host.agent()!;
      await agent.link.setMode({ sessionId: agent.sessionId, modeId: wanted });
      mode = wanted;
    }
    this.host.emit("mode", { mode }, mode ? { mode } : undefined);
    // the mode a session started in is its own from then on: changing the default later does not move it
    if (mode === wanted && available.includes(wanted)) this.remember("mode", wanted);
  }

  /** The model goes first: what the other options offer depends on it. A change the agent refuses is reported, not retried. */
  async applyPending(): Promise<void> {
    while (this.pending.size) {
      const configId = this.pending.has("model") ? "model" : this.pending.keys().next().value!;
      const value = this.pending.get(configId)!;
      this.pending.delete(configId);
      await this.apply(configId, value).catch((err) => this.host.emit("error", { message: `could not change "${configId}": ${errMsg(err)}` }));
    }
  }

  async apply(configId: string, value: string | boolean): Promise<void> {
    const agent = this.host.agent();
    if (!agent) throw new Error("agent not ready");
    const res = await agent.link.setConfigOption((typeof value === "boolean" ? { sessionId: agent.sessionId, configId, type: "boolean", value } : { sessionId: agent.sessionId, configId, value }) as never);
    this.host.emit("update", { sessionUpdate: "config_option_update", configOptions: (res as { configOptions: unknown }).configOptions });
    if (configId === "mode" && typeof value === "string") {
      this.host.emit("mode", { mode: value }, { mode: value });
    }
  }
}
