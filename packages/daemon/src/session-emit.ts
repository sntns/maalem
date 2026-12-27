import type { EventData, EventKind, SessionEvent } from "@maalem/protocol";
import type { SessionRowPatch } from "./store.js";

/** How the parts of a session write to its log: with the row patch the entry explains, in one transaction. */
export type Emit = <K extends EventKind>(kind: K, data: EventData<K>, row?: SessionRowPatch) => SessionEvent;

export function errMsg(err: unknown): string {
  return String(err instanceof Error ? err.message : err);
}
