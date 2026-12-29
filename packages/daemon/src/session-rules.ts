import type { SessionEvent, SessionState } from "@maalem/protocol";

/**
 * What a session's state allows, as pure functions: the rules the state machine of `Session` applies,
 * kept apart so they can be read and tested without an agent. `claimed` is the synchronous claim a
 * prompt takes between being accepted and the state becoming `working`.
 */

/** A turn is in flight (or about to be): a second one must not start. */
export function turnRunning(state: SessionState, claimed: boolean): boolean {
  return claimed || state === "working" || state === "waiting-approval";
}

/** Busy for the queue: a turn, or the agent still starting. */
export function busyForQueue(state: SessionState, claimed: boolean): boolean {
  return turnRunning(state, claimed) || state === "starting";
}

/** Is there no turn running? During one, a changed option goes to the agent as is, and waits for the end only if refused. */
export function canChangeOptions(state: SessionState): boolean {
  return state !== "working" && state !== "waiting-approval";
}

/** A session that stopped (or failed) can be brought back, provided its worktrees are still there. */
export function isResumable(state: SessionState, worktreesExist: boolean): boolean {
  return (state === "suspended" || state === "failed") && worktreesExist;
}

/** Had an agent running, or starting, when the daemon stopped (remembered in the log so the next start resumes it). */
export function wasActive(state: SessionState): boolean {
  return state === "idle" || state === "starting" || state === "working" || state === "waiting-approval";
}

/** A turn was cut short by a stop or a restart. */
export function interruptedByStop(state: SessionState): boolean {
  return state === "working" || state === "waiting-approval" || state === "starting";
}

export type SubmitPlan = "send" | "queue" | "queue-and-resume" | "queue-and-drain" | "closed" | "full";

/** What to do with a prompt the human typed. */
export function planSubmit(o: { state: SessionState; claimed: boolean; queued: number; max: number }): SubmitPlan {
  const busy = busyForQueue(o.state, o.claimed);
  if (!busy && o.queued === 0) return "send";
  if (o.state === "closed") return "closed";
  if (o.queued >= o.max) return "full";
  if (o.state === "suspended" || o.state === "failed") return "queue-and-resume";
  return "queue-and-drain";
}

/** The queue's first prompt goes out only when the agent is idle, no turn is claimed and no budget blocks it. */
export function canDrain(o: { state: SessionState; claimed: boolean; queued: number; overBudget: boolean }): boolean {
  return o.queued > 0 && !o.claimed && o.state === "idle" && !o.overBudget;
}

/** Tools whose work lives in the agent's process and reports back to it later (names of Claude's). */
const BACKGROUND_TOOLS = new Set(["Monitor", "CronCreate", "ScheduleWakeup"]);

/** How many background tasks the agent started since its process was last started: they die (or go silent) with it. */
/** When the session last did something, for the resume order at start: a person marking turns read is not activity. */
export function lastActivity(events: readonly SessionEvent[]): number {
  for (let i = events.length - 1; i >= 0; i--) if (events[i]!.kind !== "turns_seen") return events[i]!.ts;
  return 0;
}

export function backgroundTasksStarted(events: readonly SessionEvent[]): number {
  const calls = new Set<string>();
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind === "session_resumed" || e.kind === "session_created") break;
    if (e.kind !== "update") continue;
    const u = e.data as { toolCallId?: string; toolName?: string; rawInput?: { run_in_background?: unknown } | null };
    if (u.toolCallId && (u.rawInput?.run_in_background === true || BACKGROUND_TOOLS.has(u.toolName ?? ""))) calls.add(u.toolCallId);
  }
  return calls.size;
}

/**
 * Did the restart cut background work the agent should look after? A stop says so itself (`lost`: a turn was cut, or something was still
 * under way). With no stop in the log (the agent died), whatever it had started counts.
 */
export function backgroundTasksLost(events: readonly SessionEvent[]): boolean {
  if (!backgroundTasksStarted(events)) return false;
  const from = events.findLastIndex((e) => e.kind === "session_resumed" || e.kind === "session_created");
  const stretch = events.slice(from + 1);
  const stops = stretch.flatMap((e) => (e.kind === "suspended" ? [e.data as { lost?: boolean }] : []));
  if (!stops.length) return true;
  // a stop written before `lost` existed: only a turn it cut tells
  return stops.some((s) => s.lost ?? stretch.some((e) => e.kind === "interrupted"));
}

/** Sent to a resumed agent that had background tasks: it remembers starting them and would otherwise wait for them. */
export const BACKGROUND_LOST_NOTICE =
  "[Maalem] Your process was restarted: the background tasks you started before (background commands, monitors, scheduled wake-ups) " +
  "no longer report to you. Some commands may still be running or may have finished. Check the ones you still need and start their " +
  "monitoring again; do nothing else.";
