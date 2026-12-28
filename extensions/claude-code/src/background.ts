import { realpathSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import type { BackgroundTask, BackgroundWatch } from "@maalem/ext-api";
import { claudeDir, projectDirName } from "./history.js";

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : undefined);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const line = (...from: unknown[]): string => (from.map(str).find((s) => s.trim()) ?? "").replace(/\s+/g, " ").trim().slice(0, 120);

/** A wake-up that is this late did fire, or never will. */
const LATE_MS = 60_000;
const CHUNK = 1 << 20;
/** Ends are looked for in what was added since the last look; past this much, only in its last part. */
const MAX_READ = 64 << 20;
const NOTE = "<task-notification>";

interface Task extends BackgroundTask {
  /** When it comes back at the latest (ms), for what fires at a set time. */
  at?: number;
  /** Where the transcript was when it started again: the ends said before are those of an earlier run. */
  from?: number;
}

/** What a finished call left running, from the `toolResponse` the adapter passes on. Undefined: nothing. */
function started(tool: string, input: Raw, out: Raw): Task | undefined {
  if (tool === "Monitor" && str(out.taskId)) return { id: str(out.taskId), kind: "monitor", label: line(input.description, input.command), returns: out.persistent !== true };
  // a subagent sent back to work goes on in the background
  if (tool === "SendMessage" && str(out.resumedAgentId)) return { id: str(out.resumedAgentId), kind: "agent", label: line(input.summary), returns: true };
  if (out.isAsync === true && str(out.agentId)) return { id: str(out.agentId), kind: "agent", label: line(out.description, input.description), returns: true };
  // a command may be a server that never ends: it does not hold a session back
  if (str(out.backgroundTaskId)) return { id: str(out.backgroundTaskId), kind: "command", label: line(input.description, input.command), returns: false };
  if (tool === "ScheduleWakeup" && typeof out.scheduledFor === "number" && out.stopped !== true) return { id: "wakeup", kind: "wakeup", label: line(input.reason), returns: true, at: out.scheduledFor };
  if (tool === "CronCreate" && str(out.id)) return { id: `cron:${str(out.id)}`, kind: "wakeup", label: line(out.humanSchedule), ...(out.recurring !== true && typeof out.nextFireAt === "number" ? { returns: true, at: out.nextFireAt } : { returns: false }) };
  return undefined;
}

/** The task a line of the transcript says is over. A notification without a status is an event of a watch that goes on, unless it says that the watch expired. */
export function endedTask(text: string): string | undefined {
  if (!text.includes(NOTE)) return undefined; // most lines, and some are megabytes long: not parsed
  let d: Raw | undefined;
  try {
    d = obj(JSON.parse(text));
  } catch {
    return undefined;
  }
  // only what Claude Code wrote itself: a tool result that quotes a notification is a list, not a text
  const said = d?.type === "queue-operation" && d.operation === "enqueue" ? str(d.content) : d?.type === "user" ? str(obj(d.message)?.content) : "";
  if (!said.startsWith(NOTE)) return undefined;
  const head = said.slice(0, 4000);
  return /<status>\w+<\/status>|<event>\[Monitor expired/.test(head) ? /<task-id>([^<]+)<\/task-id>/.exec(head)?.[1] : undefined;
}

/**
 * What Claude Code left running. Its adapter tells of the starts (the answer of each tool) and of the end of a turn Claude took by itself
 * (`_claude/origin` on the figures that close it), not of the end of a task: that one is read in Claude Code's own transcript.
 */
export function watchBackground(o: { sessionId: string; cwd: string }, root: () => string = claudeDir, now: () => number = Date.now): BackgroundWatch {
  const tasks = new Map<string, Task>();
  const inputs = new Map<string, Raw>();
  const file = () => path.join(root(), "projects", projectDirName(realpathSync(o.cwd)), `${o.sessionId}.jsonl`);
  const size = () => {
    try {
      return statSync(file()).size;
    } catch {
      return 0;
    }
  };

  /** How far the transcript was read (a line still being written is left for the next look). */
  let read = size();

  function calls(u: Raw): void {
    const id = str(u.toolCallId);
    const claude = obj(obj(u._meta)?.claudeCode);
    if (!id || str(claude?.parentToolUseId)) return; // a subagent waits for what it started itself
    const input = obj(u.rawInput);
    if (input && Object.keys(input).length) inputs.set(id, input);
    const out = obj(claude?.toolResponse);
    if (!out) return;
    const given = inputs.get(id) ?? {};
    inputs.delete(id);
    const tool = str(claude?.toolName);
    if (tool === "TaskStop") tasks.delete(str(out.task_id));
    else if (tool === "CronDelete") tasks.delete(`cron:${str(out.id)}`);
    else if (tool === "ScheduleWakeup" && out.stopped === true) tasks.delete("wakeup");
    const task = started(tool, given, out);
    if (!task) return;
    if (tool === "SendMessage") {
      task.from = size();
      task.label ||= tasks.get(task.id)?.label ?? "";
    }
    tasks.set(task.id, task);
  }

  return {
    update(update) {
      const u = obj(update) ?? {};
      if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") calls(u);
      if (u.sessionUpdate !== "usage_update") return {};
      const origin = obj(obj(u._meta)?.["_claude/origin"]);
      if (!origin || origin.kind === "human") return {};
      if (origin.handback === true) tasks.delete(str(origin.senderTaskId));
      return { ownTurnEnded: true };
    },

    async refresh(turnEnded = false) {
      if (turnEnded) {
        inputs.clear(); // calls that never answered
        for (const [id, t] of tasks) if (t.at !== undefined && now() >= t.at) tasks.delete(id); // this turn is what it was for
      }
      // nothing to look for: what was written so far ends nothing that starts later
      if (![...tasks.values()].some((t) => t.kind !== "wakeup")) return void (read = size());
      try {
        const f = await open(file(), "r");
        try {
          const end = (await f.stat()).size;
          let at = Math.max(Math.min(read, end), end - MAX_READ);
          let rest: Buffer[] = [];
          let lineAt = at;
          while (at < end) {
            const buf = Buffer.alloc(Math.min(CHUNK, end - at));
            const { bytesRead } = await f.read(buf, 0, buf.length, at);
            if (!bytesRead) break;
            at += bytesRead;
            let from = 0;
            for (let nl = buf.indexOf(10); nl >= 0 && nl < bytesRead; nl = buf.indexOf(10, from)) {
              const over = endedTask(Buffer.concat([...rest, buf.subarray(from, nl)]).toString("utf8"));
              if (over && lineAt >= (tasks.get(over)?.from ?? 0)) tasks.delete(over);
              rest = [];
              from = nl + 1;
              lineAt = at - bytesRead + from;
            }
            rest.push(buf.subarray(from, bytesRead));
          }
          read = lineAt;
        } finally {
          await f.close();
        }
      } catch {
        // no transcript to read: what is listed stays until the agent or its process says otherwise
      }
    },

    tasks() {
      for (const [id, t] of tasks) if (t.at !== undefined && now() > t.at + LATE_MS) tasks.delete(id);
      return [...tasks.values()].map(({ at: _at, from: _from, ...t }) => t);
    },
  };
}
