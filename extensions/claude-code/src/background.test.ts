import { afterAll, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { watchBackground } from "./background.js";
import { projectDirName } from "./history.js";

const root = realpathSync(mkdtempSync(path.join(tmpdir(), "maalem-claude-background-")));
afterAll(() => rmSync(root, { recursive: true }));
const cwd = path.join(root, "work");
const projects = path.join(root, "projects", projectDirName(cwd));
mkdirSync(cwd);
mkdirSync(projects, { recursive: true });

let n = 0;
/** A watch on a conversation of its own, its transcript, and the two updates a finished call is made of. */
function setup(now = () => 1_000_000) {
  const sessionId = `s${++n}`;
  const file = path.join(projects, `${sessionId}.jsonl`);
  writeFileSync(file, "");
  const watch = watchBackground({ sessionId, cwd }, () => root, now);
  let calls = 0;
  const call = (toolName: string, rawInput: unknown, toolResponse: unknown, parentToolUseId?: string) => {
    const toolCallId = `t${++calls}`;
    const parent = parentToolUseId ? { parentToolUseId } : {};
    watch.update({ sessionUpdate: "tool_call", toolCallId, rawInput, _meta: { claudeCode: { toolName, ...parent } } });
    watch.update({ sessionUpdate: "tool_call_update", toolCallId, _meta: { claudeCode: { toolName, toolResponse, ...parent } } });
  };
  const log = (line: unknown) => appendFileSync(file, `${JSON.stringify(line)}\n`);
  const labels = () => watch.tasks().map((t) => `${t.kind}:${t.label}:${t.returns}`);
  return { watch, call, log, labels, file };
}
const note = (id: string, status?: string) => `<task-notification>\n<task-id>${id}</task-id>\n${status ? `<status>${status}</status>\n` : ""}<summary>x</summary>\n</task-notification>`;

test("lists what the agent started and says which of it brings the agent back", () => {
  const { call, labels } = setup();
  call("Agent", { description: "Review the merge", prompt: "…" }, { isAsync: true, status: "async_launched", agentId: "a1", description: "Review the merge" });
  call("Monitor", { description: "CI checks of PR #25", command: "…" }, { taskId: "m1", timeoutMs: 60_000, persistent: false });
  call("Monitor", { description: "errors in the log" }, { taskId: "m2", timeoutMs: 0, persistent: true });
  call("Bash", { command: "bun run dev", run_in_background: true }, { stdout: "", backgroundTaskId: "b1" });
  call("ScheduleWakeup", { reason: "look at the deploy" }, { scheduledFor: 1_300_000, clampedDelaySeconds: 300, wasClamped: false });
  expect(labels()).toEqual(["agent:Review the merge:true", "monitor:CI checks of PR #25:true", "monitor:errors in the log:false", "command:bun run dev:false", "wakeup:look at the deploy:true"]);
});

test("leaves out what ended with its call, and what a subagent started for itself", () => {
  const { call, labels } = setup();
  call("Agent", { description: "Quick look" }, { status: "completed", agentId: "a1" });
  call("Bash", { command: "ls" }, { stdout: "x" });
  call("Bash", { command: "sleep 9" }, { backgroundTaskId: "b1" }, "toolu_parent");
  expect(labels()).toEqual([]);
});

test("forgets a task that was stopped, handed back its report, or whose time has passed", () => {
  let now = 1_000_000;
  const { watch, call, labels } = setup(() => now);
  call("Monitor", { description: "a" }, { taskId: "m1", timeoutMs: 600_000 });
  call("TaskStop", { task_id: "m1" }, { message: "stopped", task_id: "m1", task_type: "local_bash" });
  expect(labels()).toEqual([]);
  call("Agent", { description: "b" }, { isAsync: true, agentId: "a1" });
  expect(watch.update({ sessionUpdate: "usage_update", cost: {}, _meta: { "_claude/origin": { kind: "peer", senderTaskId: "a1", handback: true } } })).toEqual({ ownTurnEnded: true });
  expect(labels()).toEqual([]);
  call("ScheduleWakeup", { reason: "c" }, { scheduledFor: 1_060_000 });
  call("ScheduleWakeup", { stop: true }, { scheduledFor: 0, stopped: true });
  expect(labels()).toEqual([]);
  call("ScheduleWakeup", { reason: "d" }, { scheduledFor: 1_060_000 });
  now = 1_061_000; // about to fire: not over yet
  expect(labels()).toEqual(["wakeup:d:true"]);
  now = 1_200_000;
  expect(labels()).toEqual([]);
});

test("a wake-up is over with the turn it caused, however short; one with no known time holds nothing back", async () => {
  let now = 1_000_000;
  const { watch, call, labels } = setup(() => now);
  call("ScheduleWakeup", { reason: "d" }, { scheduledFor: 1_060_000 });
  await watch.refresh();
  expect(labels()).toEqual(["wakeup:d:true"]);
  now = 1_065_000;
  await watch.refresh(true); // the turn it caused ended
  expect(labels()).toEqual([]);
  call("CronCreate", { cron: "0 9 * * *" }, { id: "c1", humanSchedule: "at 9:00", recurring: false });
  expect(labels()).toEqual(["wakeup:at 9:00:false"]);
});

test("a watch that expired is over, though its notification has no status", async () => {
  const { watch, call, log, labels } = setup();
  call("Monitor", { description: "a" }, { taskId: "m1", timeoutMs: 60_000 });
  log({ type: "queue-operation", operation: "enqueue", content: '<task-notification>\n<task-id>m1</task-id>\n<summary>Monitor event: "a"</summary>\n<event>[Monitor expired after 1m with no events delivered. Re-arm it if you still need the watch.]</event>\n</task-notification>' });
  await watch.refresh();
  expect(labels()).toEqual([]);
});

test("a subagent sent back to work is waited for again, whatever its first end said", async () => {
  const { watch, call, log, labels } = setup();
  call("Agent", { description: "Review the merge" }, { isAsync: true, agentId: "a1", description: "Review the merge" });
  log({ type: "queue-operation", operation: "enqueue", content: note("a1", "completed") });
  call("SendMessage", { to: "a1", summary: "check again" }, { success: true, resumedAgentId: "a1" });
  await watch.refresh();
  expect(labels()).toEqual(["agent:check again:true"]);
  log({ type: "queue-operation", operation: "enqueue", content: note("a1", "completed") });
  await watch.refresh();
  expect(labels()).toEqual([]);
});

test("a task over before its start is heard of is not waited for", async () => {
  const { watch, call, log, labels } = setup();
  log({ type: "queue-operation", operation: "enqueue", content: note("m1", "completed") });
  call("Monitor", { description: "quick" }, { taskId: "m1", timeoutMs: 60_000 });
  await watch.refresh();
  expect(labels()).toEqual([]);
});

test("only the figures at the end of a turn the agent took by itself end it", () => {
  const { watch } = setup();
  expect(watch.update({ sessionUpdate: "usage_update", used: 3 })).toEqual({});
  expect(watch.update({ sessionUpdate: "usage_update", _meta: { "_claude/origin": { kind: "human" } } })).toEqual({});
  expect(watch.update({ sessionUpdate: "usage_update", _meta: { "_claude/origin": { kind: "task-notification" } } })).toEqual({ ownTurnEnded: true });
});

test("reads in the transcript the ends no update tells of", async () => {
  const { watch, call, log, labels } = setup();
  call("Agent", { description: "one" }, { isAsync: true, agentId: "a1" });
  call("Monitor", { description: "two" }, { taskId: "m1", timeoutMs: 600_000 });
  call("Bash", { command: "three" }, { backgroundTaskId: "b1" });
  await watch.refresh();
  expect(labels()).toHaveLength(3);
  log({ type: "queue-operation", operation: "enqueue", content: note("m1") }); // an event of the watch, which goes on
  log({ type: "user", message: { role: "user", content: note("a1", "completed") } });
  log({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: note("b1", "completed") }] } }); // quoted by a tool: says nothing
  await watch.refresh();
  expect(labels()).toEqual(["monitor:two:true", "command:three:false"]);
  log({ type: "queue-operation", operation: "enqueue", content: note("m1", "killed") });
  await watch.refresh();
  expect(labels()).toEqual(["command:three:false"]);
});

test("a line still being written is read once whole, and a missing transcript is no error", async () => {
  const { watch, call, labels, file } = setup();
  call("Agent", { description: "é" }, { isAsync: true, agentId: "a1" });
  const line = JSON.stringify({ type: "queue-operation", operation: "enqueue", content: note("a1", "completed") });
  appendFileSync(file, line.slice(0, 40));
  await watch.refresh();
  expect(labels()).toHaveLength(1);
  appendFileSync(file, `${line.slice(40)}\n`);
  await watch.refresh();
  expect(labels()).toHaveLength(0);
  call("Agent", { description: "f" }, { isAsync: true, agentId: "a2" });
  rmSync(file);
  await watch.refresh();
  expect(labels()).toHaveLength(1);
});
