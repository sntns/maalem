/** What the core and the page need to know about a tool call, whichever agent made it. */
export interface ToolMeta {
  /** The agent's own name for the tool (for example `mcp__server__tool`). */
  name?: string;
  /** The tool call this one runs inside (a subagent's calls belong to the call that started it). */
  parentId?: string;
}

/** The fields of an `update` event that carry it. The daemon fills them from the agent's provider (`AgentProvider.toolMeta`). */
export interface ToolMetaFields {
  toolName?: string;
  parentToolCallId?: string | null;
  /** Legacy: logs recorded before providers normalised it still hold Claude Code's convention here. */
  _meta?: unknown;
}

/** The agent put a summary in place of what it remembered of the conversation, to make room. */
export interface Compaction {
  /** Tokens of context before and after, when the agent says them. */
  before?: number;
  after?: number;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/**
 * Reads the tool name and parent of an `update` event. The neutral fields win; events stored before they existed
 * (Claude Code was the only agent then) are read through the old `_meta.claudeCode` convention, here and nowhere else.
 */
export function toolMetaOf(u: ToolMetaFields | null | undefined): ToolMeta {
  if (!u) return {};
  const legacy = (u._meta as { claudeCode?: { toolName?: unknown; parentToolUseId?: unknown } } | null | undefined)?.claudeCode;
  const name = str(u.toolName) ?? str(legacy?.toolName);
  const parentId = str(u.parentToolCallId) ?? str(legacy?.parentToolUseId);
  return { ...(name ? { name } : {}), ...(parentId ? { parentId } : {}) };
}

/** What an `update` event says of a compaction, `undefined` when it is about something else (the agent reports it as a tool call named `compact`). */
export function compactionOf(u: (ToolMetaFields & { sessionUpdate?: string; rawOutput?: unknown }) | null | undefined): Compaction | undefined {
  if (!u || !/^tool_call(_update)?$/.test(u.sessionUpdate ?? "") || toolMetaOf(u).name !== "compact") return undefined;
  const out = u.rawOutput as { preTokens?: unknown; postTokens?: unknown } | null | undefined;
  const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  const before = count(out?.preTokens), after = count(out?.postTokens);
  return { ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}) };
}
