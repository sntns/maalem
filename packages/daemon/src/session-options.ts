import type * as acp from "@agentclientprotocol/sdk/unstable";
import { canUseMode } from "@maalem/protocol";
import type { AgentLink } from "./agent-link.js";
import { errMsg, type Emit } from "./session-emit.js";

export interface OptionsHost {
  emit: Emit;
  /** The running agent and its own session id, once both are there. */
  agent(): { link: AgentLink; sessionId: string } | undefined;
  /** Saves what was chosen with the session (not for one being deleted). */
  save(chosen: Record<string, string | boolean>): void;
  defaultMode(): string | undefined;
  /** Who granted the default mode (see `SessionServices.defaultModeBy`). */
  defaultModeBy?(): string | undefined;
  /** Records the default mode as granted by `by` (a `mode_granted` entry). */
  grant?(mode: string, by: string): void;
}

/** The values a `select` config option offers (flat, or in groups). */
function selectValues(option: unknown): string[] {
  const opts = (option as { options?: unknown } | undefined)?.options;
  if (!Array.isArray(opts)) return [];
  return opts.flatMap((o: { value?: unknown; options?: unknown }) => (Array.isArray(o?.options) ? selectValues(o) : typeof o?.value === "string" ? [o.value] : []));
}

/**
 * Which value of the agent's `model` option an adopted session goes on with, given the model its own record last names (an id such as
 * `claude-opus-5-6`, which need not be a value of the option). An option of exactly that value; else, when the agent resumed that very
 * session, the model it reports for it (it knows what its aliases run, Maalem does not); else none: a family alias is never guessed.
 */
export function adoptedModelValue(reported: unknown, model: string, resumed: boolean): string | undefined {
  const option = (Array.isArray(reported) ? (reported as { id?: string; currentValue?: unknown }[]) : []).find((o) => o?.id === "model");
  if (!option) return undefined;
  if (selectValues(option).includes(model)) return model;
  return resumed && typeof option.currentValue === "string" && option.currentValue ? option.currentValue : undefined;
}

/** Model, effort, permission mode… of one session: what was chosen, and giving it to the agent. */
export class AgentOptions {
  /** By config id: saved with the session, so a resumed agent gets it back. */
  private chosen: Record<string, string | boolean> = {};
  /** While the agent session is being opened, what it reports are its defaults: they must not replace what was chosen. */
  restoring = false;
  /** The model an adopted session last ran with, until the agent session is open (then made the session's choice when it is offered). */
  private adoptedModel?: string;
  /** Likewise its mode, when it may be kept: used instead of the default mode if the agent offers it. */
  private adoptedMode?: string;
  /** Changes asked during a turn that the agent refused then, by config id (kept in memory: a daemon restart forgets them). */
  readonly pending = new Map<string, string | boolean>();

  constructor(private host: OptionsHost, saved: string | null | undefined) {
    try {
      this.chosen = saved ? (JSON.parse(saved) as Record<string, string | boolean>) : {};
    } catch {
      this.chosen = {};
    }
  }

  /** The permission mode as last chosen or reported (by a person or by the agent itself). */
  get mode(): string | undefined {
    return typeof this.chosen.mode === "string" ? this.chosen.mode : undefined;
  }

  remember(configId: string, value: string | boolean): void {
    if (this.chosen[configId] === value) return;
    this.chosen[configId] = value;
    this.host.save(this.chosen);
  }

  /**
   * A session adopted from the agent's own history goes on with the mode it last ran in, when whoever adopts it may use that mode
   * (`unattended`: may use the modes that stop asking), and with its model once the agent tells what it offers. A later choice wins.
   */
  adopt(ranWith: { model?: string; mode?: string }, unattended: boolean): void {
    if (ranWith.mode && canUseMode(ranWith.mode, unattended)) this.adoptedMode = ranWith.mode;
    if (ranWith.model) this.adoptedModel = ranWith.model;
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

  /**
   * Puts back what was chosen for this session where the agent starts with something else. The model goes first. `resumed`: the agent
   * took the session up again (not a new one).
   */
  async restore(reported: unknown, resumed = false): Promise<void> {
    if (this.adoptedModel !== undefined) {
      const value = this.chosen.model === undefined ? adoptedModelValue(reported, this.adoptedModel, resumed) : undefined;
      this.adoptedModel = undefined;
      if (value !== undefined) this.remember("model", value);
    }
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
    const available = modes?.availableModes?.map((m) => m.id) ?? [];
    const adopted = this.adoptedMode && available.includes(this.adoptedMode) ? this.adoptedMode : undefined;
    this.adoptedMode = undefined;
    const fromSetting = chosen === undefined && adopted === undefined ? this.host.defaultMode() : undefined;
    const wanted = chosen ?? adopted ?? fromSetting ?? process.env.MAALEM_MODE ?? "default";
    let mode = modes?.currentModeId;
    if (mode !== wanted && available.includes(wanted)) {
      const agent = this.host.agent()!;
      await agent.link.setMode({ sessionId: agent.sessionId, modeId: wanted });
      mode = wanted;
    }
    this.host.emit("mode", { mode }, mode ? { mode } : undefined);
    // the mode a session started in is its own from then on: changing the default later does not move it
    if (mode === wanted && available.includes(wanted)) {
      this.remember("mode", wanted);
      // the admins' default-mode setting is their grant (once: from then on the mode is the session's own choice); an adopted mode is not
      const by = fromSetting !== undefined && wanted === fromSetting ? this.host.defaultModeBy?.() : undefined;
      if (by) this.host.grant?.(wanted, by);
    }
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
