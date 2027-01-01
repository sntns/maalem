import type { RelayDaemonInfo } from "@maalem/protocol";
import { formatTag } from "@/i18n";

/** The machines as their page lists them: when each was added is kept only for those that share a name, to tell them apart. */
export function machineRows(list: RelayDaemonInfo[]): RelayDaemonInfo[] {
  const named = new Map<string, number>();
  for (const d of list) named.set(d.name, (named.get(d.name) ?? 0) + 1);
  return list.map(({ addedAt, ...d }) => ({ ...d, ...(addedAt && named.get(d.name)! > 1 ? { addedAt } : {}) }));
}

export const day = (ts: number) => new Date(ts).toLocaleDateString(formatTag.value, { day: "numeric", month: "long" });
export const moment = (ts: number) => new Date(ts).toLocaleString(formatTag.value, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
