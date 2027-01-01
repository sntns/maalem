import { endsTurn, eventAs, type SessionEvent } from "@maalem/protocol";

/**
 * What the daemon does because a session wrote an event. Deciding is separate from doing: `reactionsTo` is pure and says which
 * reactions an event calls for; `app.ts` carries them out (`switch` over `Reaction["do"]`, exhaustive, so a new reaction fails the
 * typecheck until someone handles it).
 */
export type Reaction =
  /** The list of sessions changed (the summary shows it, e.g. the queue length). */
  | { do: "refresh_sessions" }
  /** The worktree changed, or what it still has to land: push a fresh diff to the pages after `delay` ms (debounced). */
  | { do: "refresh_diff"; delay: number }
  /** Usage may have changed: say it when a budget is near or used up, stop the turn if it must. */
  | { do: "check_budgets" }
  /** A turn ended: run the workspace's checks if it asks for it. */
  | { do: "run_checks" }
  /** A turn ended: did the agent write outside its session's folders? */
  | { do: "look_outside" };

export const DIFF_DELAY = 400;
/** After a tool finished the files are written but the agent is not done: look a little later. */
export const TOOL_DONE_DIFF_DELAY = 800;

export function reactionsTo(ev: SessionEvent): Reaction[] {
  const out: Reaction[] = [];
  if (ev.kind.startsWith("prompt_")) out.push({ do: "refresh_sessions" }); // the queue length is part of the summary
  if (ev.kind === "permission" || ev.kind === "permission_resolved") out.push({ do: "refresh_sessions" }); // the pending question is part of the summary
  if (ev.kind === "ci_followed") out.push({ do: "refresh_sessions" }); // whether a person has to look at the pull request is too
  if (ev.kind === "folders_missing") out.push({ do: "refresh_sessions" }); // why its folders cannot be made again is too
  const over = endsTurn(ev);
  if (ev.kind === "fs_write" || ev.kind === "delivery" || ev.kind === "outside_work" || over) out.push({ do: "refresh_diff", delay: DIFF_DELAY });
  const update = eventAs(ev, "update")?.data;
  if (over || update?.sessionUpdate === "usage_update") out.push({ do: "check_budgets" });
  if (over) out.push({ do: "run_checks" }, { do: "look_outside" });
  if (update?.sessionUpdate === "tool_call_update" && update.status === "completed") out.push({ do: "refresh_diff", delay: TOOL_DONE_DIFF_DELAY });
  return out;
}

