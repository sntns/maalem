import { eventAs, type SessionEvent } from "@maalem/protocol";

/**
 * What an agent may do to other sessions through Maalem's tools, as pure rules: which sessions it may act on, how many it may start,
 * and when a session may be removed rather than archived. The tools (coordination.ts) gather the facts and carry out the verdict.
 */

export const AGENT_LIMITS = {
  /** A session a person started is depth 0, its sub-sessions 1, theirs 2: those start none. */
  maxDepth: 2,
  /** Open sub-sessions one session may have. */
  openChildren: 8,
  /** Open sessions agents started in one workspace. */
  openPerWorkspace: 16,
  /** Sessions one agent may start in one turn. */
  perTurn: 4,
  /** Sessions started within an hour in the tree of one session a person started (closed or removed ones count too). */
  perHourPerRoot: 24,
} as const;

export type AgentLimits = { readonly [K in keyof typeof AGENT_LIMITS]: number };

const HOUR = 3_600_000;
const MAX_KEY = 100;

/** The agent may not do what it asked; the message is for the agent (a tool result). */
export class ActionRefused extends Error {}

/** What the rules need to know of a session. */
export interface SessionNode {
  id: string;
  workspaceId?: string | undefined;
  /** The session whose agent started it. */
  parentId?: string | undefined;
  /** Not closed. */
  open: boolean;
  createdAt: number;
}
export type Nodes = ReadonlyMap<string, SessionNode>;

/** The daemon's sessions as the rules see them. */
export function sessionNodes(list: Iterable<{ id: string; workspaceId?: string | undefined; parentId?: string | undefined; state: string; createdAt: number }>): Map<string, SessionNode> {
  return new Map([...list].map((s) => [s.id, { id: s.id, workspaceId: s.workspaceId, parentId: s.parentId, open: s.state !== "closed", createdAt: s.createdAt }]));
}

/** The sessions above this one, its parent first. Stops at a session that is gone, and never loops on bad data. */
export function ancestors(id: string, nodes: Nodes): string[] {
  const up: string[] = [];
  const seen = new Set([id]);
  for (let p = nodes.get(id)?.parentId; p && !seen.has(p); p = nodes.get(p)?.parentId) {
    up.push(p);
    seen.add(p);
    if (!nodes.has(p)) break;
  }
  return up;
}
export const depthOf = (id: string, nodes: Nodes): number => ancestors(id, nodes).length;
/** The session a person started at the top of this one's tree (itself when a person started it). */
export const rootOf = (id: string, nodes: Nodes): string => ancestors(id, nodes).at(-1) ?? id;
export const isDescendant = (id: string, of: string, nodes: Nodes): boolean => ancestors(id, nodes).includes(of);

/**
 * The session an agent may act on: one of its own workspace that it started, directly or through its sub-sessions. Never itself, never
 * its parent, never a session a person started.
 */
export function actionTarget(callerId: string, targetId: string, nodes: Nodes): SessionNode {
  const caller = nodes.get(callerId);
  if (!caller?.workspaceId) throw new ActionRefused("This session belongs to no workspace: it cannot act on other sessions.");
  const target = nodes.get(targetId);
  if (!target || target.workspaceId !== caller.workspaceId) throw new ActionRefused("Unknown session in your workspace. Use the ids session_list returns.");
  if (target.id === caller.id) throw new ActionRefused("A session cannot act on itself through these tools.");
  if (!isDescendant(target.id, caller.id, nodes)) throw new ActionRefused("You can only act on the sessions you started (your sub-sessions and theirs).");
  return target;
}

/** The session this caller already started with this key, from its own log (a retried creation gets it back instead of a second one). */
export function spawnedByKey(events: readonly SessionEvent[], key: string): string | undefined {
  for (const e of events) {
    const s = eventAs(e, "session_spawned");
    if (s && s.data.key === key && typeof s.data.id === "string") return s.data.id;
  }
  return undefined;
}

/** How many sessions the caller started in its current turn (since its last prompt). */
export function spawnedThisTurn(events: readonly SessionEvent[]): number {
  let n = 0;
  for (let i = events.length - 1; i >= 0 && events[i]!.kind !== "user_prompt"; i--) if (events[i]!.kind === "session_spawned") n++;
  return n;
}

export interface CreateRequest {
  caller: string;
  /** The caller's idempotency key for this creation. */
  key: string;
  nodes: Nodes;
  /** The caller's log: its earlier creations by key, and those of this turn. */
  events: readonly SessionEvent[];
  now: number;
}

/** A place held for a session being started: `done` once it exists and the caller's log names it (`session_spawned`), `release` if it could not be started. */
export interface Slot {
  done(id: string): void;
  release(): void;
}

interface Held {
  caller: string;
  key: string;
  workspace: string;
  root: string;
}

/**
 * The places of the sessions agents are starting. `reserve` checks the limits and holds a place in the same synchronous step, so two
 * calls that both wait on a slow start cannot both pass the last free place. Starts it remembers (`done`) keep counting towards the hourly
 * limit even once those sessions are removed (until the daemon restarts; the sessions that remain count from their own rows).
 */
export class SpawnSlots {
  private held = new Set<Held>();
  /** By root: id → when it was started, for the hourly limit. */
  private started = new Map<string, Map<string, number>>();

  constructor(private limits: AgentLimits = AGENT_LIMITS) {}

  /** `existing`: the caller already started a session with this key. Throws `ActionRefused` when a limit is reached. */
  reserve(r: CreateRequest): { existing: string } | { slot: Slot } {
    const key = r.key.trim();
    if (!key || key.length > MAX_KEY) throw new ActionRefused(`"key" is required: a short text of yours (at most ${MAX_KEY} characters) that names this creation, so a retry does not start a second session`);
    const caller = r.nodes.get(r.caller);
    if (!caller?.open) throw new ActionRefused("unknown session");
    if (!caller.workspaceId) throw new ActionRefused("This session belongs to no workspace: it cannot start sessions.");
    const existing = spawnedByKey(r.events, key);
    if (existing) return { existing };
    const held = [...this.held];
    if (held.some((h) => h.caller === r.caller && h.key === key)) throw new ActionRefused("A session with this key is already being started: wait for that answer.");
    const L = this.limits;
    if (depthOf(r.caller, r.nodes) + 1 > L.maxDepth) throw new ActionRefused(`Sub-sessions cannot be nested deeper than ${L.maxDepth} levels: do this work yourself, or ask the session above you.`);
    const nodes = [...r.nodes.values()];
    const children = nodes.filter((n) => n.open && n.parentId === r.caller).length + held.filter((h) => h.caller === r.caller).length;
    if (children >= L.openChildren) throw new ActionRefused(`You already have ${L.openChildren} open sub-sessions: archive the finished ones first.`);
    const workspace = caller.workspaceId;
    const inWorkspace = nodes.filter((n) => n.open && n.parentId && n.workspaceId === workspace).length + held.filter((h) => h.workspace === workspace).length;
    if (inWorkspace >= L.openPerWorkspace) throw new ActionRefused(`This workspace already has ${L.openPerWorkspace} open sessions started by agents: archive some first.`);
    if (spawnedThisTurn(r.events) + held.filter((h) => h.caller === r.caller).length >= L.perTurn) throw new ActionRefused(`You already started ${L.perTurn} sessions in this turn: wait for them, or finish the turn.`);
    const root = rootOf(r.caller, r.nodes);
    const since = r.now - HOUR;
    const recent = new Set(nodes.filter((n) => n.parentId && n.createdAt > since && rootOf(n.id, r.nodes) === root).map((n) => n.id));
    for (const [id, at] of this.started.get(root) ?? []) if (at > since) recent.add(id);
    if (recent.size + held.filter((h) => h.root === root).length >= L.perHourPerRoot) throw new ActionRefused(`${L.perHourPerRoot} sessions were already started from this tree in the last hour: wait, or ask the human.`);
    const h: Held = { caller: r.caller, key, workspace, root };
    this.held.add(h);
    return {
      slot: {
        done: (id) => {
          if (!this.held.delete(h)) return;
          const at = this.started.get(root) ?? new Map<string, number>();
          for (const [x, t] of at) if (t <= since) at.delete(x);
          at.set(id, r.now);
          this.started.set(root, at);
        },
        release: () => void this.held.delete(h),
      },
    };
  }
}

/** What a session's worktree holds that removing it would lose. */
export interface WorkFacts {
  mount: string;
  /** Commits of its branch that no remote has. */
  unpushed: number;
  /** Files changed or added and not committed. */
  uncommitted: number;
}

/**
 * Archiving (closing, the worktree kept) is always allowed on a session the agent may act on. Removing it (worktree and branch gone)
 * only when nothing would be lost: no unpushed commit, no uncommitted change, in every repository. Facts that could not be read
 * (`undefined`) refuse the removal.
 */
export function checkClose(remove: boolean, work: readonly WorkFacts[] | undefined): void {
  if (!remove) return;
  if (!work) throw new ActionRefused("What this session holds could not be read: archive it instead (remove: false).");
  const at = work.filter((w) => w.unpushed > 0 || w.uncommitted > 0);
  if (at.length) {
    const said = at.map((w) => `${w.mount}: ${[w.unpushed ? `${w.unpushed} unpushed commit(s)` : "", w.uncommitted ? `${w.uncommitted} uncommitted file(s)` : ""].filter(Boolean).join(", ")}`);
    throw new ActionRefused(`Removing it would lose work (${said.join("; ")}): archive it instead (remove: false).`);
  }
}
