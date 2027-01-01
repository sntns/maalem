import { eventAs } from "./events.js";
import type { SessionEvent } from "./index.js";

/** What the event log says about a session, for the facts that are also kept on its row. A field is absent when the log never said it. */
export interface SessionFacts {
  title?: string;
  mode?: string;
  /** The agent-side session id of the latest `session_created`, or the one it took when its folders were made again elsewhere. */
  acpSessionId?: string;
  /** The state of the latest `state` event. */
  state?: string;
  /** The session whose agent started this one (`spawned`). */
  parent?: string;
}

/**
 * The log is the source of truth; the session row is a copy kept for quick listing. After a crash (or data written before the two
 * were updated together) they can differ: this reads the log so the row can be repaired. Latest event wins; odd payloads are skipped.
 */
export function foldSessionFacts(events: SessionEvent[]): SessionFacts {
  const f: SessionFacts = {};
  for (const e of events) {
    const titled = eventAs(e, "titled");
    if (titled && typeof titled.data.title === "string" && titled.data.title) f.title = titled.data.title;
    const renamed = eventAs(e, "renamed");
    if (renamed && typeof renamed.data.to === "string" && renamed.data.to) f.title = renamed.data.to;
    const mode = eventAs(e, "mode");
    if (mode && typeof mode.data.mode === "string" && mode.data.mode) f.mode = mode.data.mode;
    const created = eventAs(e, "session_created");
    if (created && typeof created.data.acpSessionId === "string" && created.data.acpSessionId) f.acpSessionId = created.data.acpSessionId;
    const remade = eventAs(e, "folders_remade");
    if (remade && typeof remade.data.acpSessionId === "string" && remade.data.acpSessionId) f.acpSessionId = remade.data.acpSessionId;
    const state = eventAs(e, "state");
    if (state && typeof state.data.state === "string") f.state = state.data.state;
    const spawned = eventAs(e, "spawned");
    if (spawned && typeof spawned.data.parent === "string" && spawned.data.parent) f.parent = spawned.data.parent;
  }
  return f;
}

/**
 * The permission mode a person last gave the session, and who (`mode_granted`, including the admins' default-mode setting it started in).
 * Undefined when nobody ever granted one: an adopted session's last mode or a mode the agent switched to by itself are not grants, and an
 * entry in an agent's name (`by` = `agent:<id>`) is skipped whoever wrote it. `ownerAdmin` false when the entry does not say. Latest grant wins, so a
 * person choosing a stricter mode lowers it.
 */
export function foldGrantedMode(events: SessionEvent[]): { mode: string; by: string; ownerAdmin: boolean } | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const g = eventAs(events[i]!, "mode_granted");
    if (g && typeof g.data.mode === "string" && g.data.mode && typeof g.data.by === "string" && g.data.by && !g.data.by.startsWith("agent:"))
      return { mode: g.data.mode, by: g.data.by, ownerAdmin: g.data.ownerAdmin === true };
  }
  return undefined;
}
