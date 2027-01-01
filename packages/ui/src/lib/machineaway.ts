import type { RelayDaemonInfo } from "@maalem/protocol";

/** How long a machine said to be online may stay silent before the page stops saying "connecting" and offers something else. */
export const SILENT_AFTER_MS = 20_000;

export interface MachineAway {
  /** `offline`: the service says that Maalem does not run there, or is out of reach. `silent`: it should be there and does not answer. */
  reason: "offline" | "silent";
  /** What to call it (nothing when the page does not know). */
  name?: string;
  lastSeen?: number;
  /** The person's machines one can open instead, the ones with workspaces first. */
  others: RelayDaemonInfo[];
}

/**
 * Whether the page must say that its machine is out of reach, with what there is to open instead. Undefined while it is connected, and
 * while it is too early to tell: a connection takes a few seconds to open.
 */
export function machineAway(o: { connected: boolean; current?: string | undefined; daemons?: RelayDaemonInfo[] | undefined; waitedMs: number }): MachineAway | undefined {
  if (o.connected) return undefined;
  const mine = o.daemons?.find((d) => d.id === o.current);
  const offline = mine?.online === false;
  if (!offline && o.waitedMs < SILENT_AFTER_MS) return undefined;
  const others = (o.daemons ?? []).filter((d) => d.online && d.id !== o.current).sort((a, b) => Number(b.workspaces.length > 0) - Number(a.workspaces.length > 0));
  return { reason: offline ? "offline" : "silent", others, ...(mine ? { name: mine.name, ...(mine.lastSeen ? { lastSeen: mine.lastSeen } : {}) } : {}) };
}

/** The workspace to open on another machine: the one this window was on when that machine has it too (its data was moved), else its first. */
export const workspaceThere = (d: RelayDaemonInfo, was: string | null | undefined): string => (d.workspaces.find((w) => w.id === was) ?? d.workspaces[0])?.id ?? "";
