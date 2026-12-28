import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineExtension, type AgentProvider } from "@maalem/ext-api";
import { claudeAccount } from "./account.js";
import { watchBackground } from "./background.js";
import { claudeHistory } from "./history.js";

// Resolve the adapter wherever the package manager put it (hoisted or per-workspace).
const ADAPTER_ENTRY = path.join(path.dirname(fileURLToPath(import.meta.resolve("@agentclientprotocol/claude-agent-acp"))), "index.js");

/**
 * Claude Code, through Anthropic's ACP adapter. It reuses the Claude Code login of the user running the daemon.
 * It is an extension like any other: nothing in the core knows about Claude, except that this agent is the default.
 */
export const claudeCode: AgentProvider = {
  id: "claude-code",
  label: "Claude Code",
  description: "Anthropic's coding agent (uses the Claude Code login of this machine).",
  // The adapter is a Node program; run it with Node even if the daemon runs on Bun.
  launch: () => ({ command: "node", args: [ADAPTER_ENTRY] }),
  // login, settings and history of Claude Code live in ~/.claude and ~/.claude.json (plus its dated backups)
  confinement: { writable: ["~/.claude", "~/.claude.json*", "~/.config/claude"] },
  // the agent may predict the user's next message (offered in the composer, accepted with Tab)
  clientCapabilities: { session: { promptSuggestions: {} } },
  // the sessions Claude Code kept in ~/.claude, to list, adopt and link
  history: claudeHistory(),
  // who is signed in to Claude Code here, to suggest a name on first launch
  account: () => claudeAccount(),
  // Claude Code's adapter names the tool and the parent call under `_meta.claudeCode`
  toolMeta: (meta) => {
    const c = (meta as { claudeCode?: { toolName?: unknown; parentToolUseId?: unknown } } | null | undefined)?.claudeCode;
    return { ...(typeof c?.toolName === "string" ? { name: c.toolName } : {}), parentId: typeof c?.parentToolUseId === "string" ? c.parentToolUseId : null };
  },
  // Claude's artifacts: the `Artifact` tool, publishing (not listing or reading), and the address it answers with
  published: (toolName, input, output) => {
    const i = (input ?? {}) as { action?: unknown; file_path?: unknown; title?: unknown };
    if (toolName !== "Artifact" || typeof i.file_path !== "string" || (i.action !== undefined && i.action !== "publish")) return undefined;
    const url = /https:\/\/claude\.ai\/[A-Za-z0-9/_-]*artifacts?\/[A-Za-z0-9/_-]+/.exec(output)?.[0];
    return url ? { file: i.file_path, url, ...(typeof i.title === "string" ? { title: i.title } : {}) } : undefined;
  },
  // the subagents, watches and wake-ups Claude leaves running when it hands the turn back
  watchBackground: (o) => watchBackground(o),
  // the adapter's "leave plan mode" answers switch the mode along with the approval
  permissionOptionMode: (optionId) => ({ "exit-plan-bypass": "bypassPermissions", "exit-plan-auto": "auto", "exit-plan-accept-edits": "acceptEdits", "exit-plan-default": "default" })[optionId],
  // quota/status and quota/status_update are unstable ACP methods of this adapter
  quota: { statusMethod: "quota/status", updateMethod: "quota/status_update", supported: (caps) => !!caps && typeof caps === "object" && "quota" in caps },
};

export default defineExtension({
  id: "claude-code",
  name: "Claude Code",
  version: "0.1.0",
  description: "Run sessions with Claude Code.",
  activate: () => ({ agents: [claudeCode] }),
});
