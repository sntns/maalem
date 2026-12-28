import type { SessionEvent } from "@maalem/protocol";
import { toRaw } from "vue";

/**
 * Something read from a session's whole log, for a list of sessions: read again only when that log grew (or when `args` change), not
 * each time another session writes.
 */
export function byLog<T, A extends (string | number)[]>(read: (events: SessionEvent[], ...args: A) => T): (id: string, events: SessionEvent[], ...args: A) => T {
  const kept = new Map<string, { key: string; value: T }>();
  return (id, events, ...args) => {
    const key = [events.length, events.at(-1)?.seq, ...args].join("/");
    const before = kept.get(id);
    if (before?.key === key) return before.value;
    const value = read(toRaw(events), ...args);
    kept.set(id, { key, value });
    return value;
  };
}
