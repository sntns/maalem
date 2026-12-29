import type { BackgroundTask, BackgroundWatch } from "@maalem/ext-api";
import type { Emit } from "./session-emit.js";

/** An agent that took a turn by itself and says nothing for this long, with no tool at work, is over (its end was not told). */
const SILENT_MS = 10 * 60_000;
/** An agent told to stop says when it has; past this, it is taken as stopped. */
const STOP_MS = 5_000;
/** While it waits, what it waits for is looked at again: an end may be told nowhere but there, and a wake-up may never fire. */
const LOOK_MS = 60_000;

/**
 * What a session's agent does when no turn asked for here runs: what it left running, and the turns it takes alone when that comes back
 * to it. The session's state stays `idle` meanwhile, since a prompt goes straight to the agent; this says what "idle" hides.
 */
export class SessionBackground {
  private watch?: BackgroundWatch;
  /** The tools under way in the turn the agent took alone. */
  private own?: Set<string>;
  private silence?: ReturnType<typeof setTimeout>;
  private stopping = false;
  private again?: ReturnType<typeof setTimeout>;
  private shown: BackgroundTask[] = [];

  /** `free`: no turn of ours runs. `changed`: the summary no longer says the same. */
  constructor(private session: { emit: Emit; free(): boolean; changed(): void }) {}

  /** Is what the agent leaves running followed (its provider can tell)? */
  get watched(): boolean {
    return !!this.watch;
  }

  /** The agent's conversation is open: whatever an earlier process had running is gone. */
  start(watch: BackgroundWatch | undefined): void {
    this.stop();
    this.watch = watch;
  }

  stop(): void {
    this.watch = undefined;
    this.shown = [];
    clearTimeout(this.again);
    this.takenOver();
  }

  /** A prompt goes to the agent: what it was doing alone is part of that turn from now on. */
  takenOver(): void {
    this.own = undefined;
    this.stopping = false;
    clearTimeout(this.silence);
  }

  /** `parent`: the call of a subagent this update belongs to: its work is not the agent's. */
  update(update: { sessionUpdate?: string; toolCallId?: string; status?: string | null }, parent?: string | null): void {
    if (!this.watch) return;
    const { ownTurnEnded } = this.watch.update(update);
    if (!this.session.free()) return;
    if (ownTurnEnded) return this.end();
    if (parent) return;
    const kind = update.sessionUpdate;
    if (kind === "tool_call" || kind === "agent_message_chunk" || kind === "agent_thought_chunk") this.begin();
    if (!this.own || this.stopping) return;
    if (update.toolCallId) {
      if (update.status === "completed" || update.status === "failed") this.own.delete(update.toolCallId);
      else if (kind === "tool_call") this.own.add(update.toolCallId); // later news of a call may come after its end
    }
    clearTimeout(this.silence);
    if (this.own.size) return;
    this.silence = setTimeout(() => this.end(), SILENT_MS);
    this.silence.unref?.();
  }

  /** The agent was told to stop. It says so itself, after what was already on its way. */
  interrupted(): void {
    if (!this.own) return;
    this.stopping = true;
    clearTimeout(this.silence);
    this.silence = setTimeout(() => this.end(), STOP_MS);
    this.silence.unref?.();
  }

  private begin(): void {
    if (this.own) return;
    this.own = new Set();
    this.session.emit("own_turn", { phase: "start" });
    this.session.changed();
  }

  private end(): void {
    if (this.own) {
      this.takenOver();
      this.shown = this.watch?.tasks() ?? []; // told together: a list without it would say "done" for a moment
      this.session.emit("own_turn", { phase: "end" });
      this.session.changed();
    }
    void this.look(true);
  }

  /** Which of what the agent started is over (`turnEnded`: a turn just ended). `show` came first, so this only shortens the list. */
  async look(turnEnded: boolean): Promise<void> {
    const watch = this.watch;
    await watch?.refresh(turnEnded);
    if (!watch || this.watch !== watch) return;
    this.show();
    clearTimeout(this.again);
    if (!this.shown.some((t) => t.returns)) return;
    this.again = setTimeout(() => void this.look(false), LOOK_MS);
    this.again.unref?.();
  }

  /** What the agent leaves running, as far as its updates say. Before the state says `idle`, or the session would look done for a moment. */
  show(): void {
    const tasks = this.watch?.tasks() ?? [];
    if (JSON.stringify(tasks) === JSON.stringify(this.shown)) return;
    this.shown = tasks;
    this.session.changed();
  }

  get alone(): boolean {
    return !!this.own;
  }

  summary(): { ownTurn?: true; background?: BackgroundTask[] } {
    return { ...(this.own ? { ownTurn: true as const } : {}), ...(this.shown.length ? { background: this.shown } : {}) };
  }
}
