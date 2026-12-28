import { describe, expect, test } from "vitest";

describe("prompt attachments", () => {
  test("the person's bubble carries what was attached, named only; malformed entries and older logs give none", async () => {
    const { buildTranscript } = await import("./transcript");
    const ref = { id: "a".repeat(64), name: "shot.png", mime: "image/png", size: 3, kind: "image" };
    const items = buildTranscript([
      { seq: 1, ts: 0, kind: "user_prompt", data: { text: "", attachments: [ref, { name: 3 }] } },
      { seq: 2, ts: 0, kind: "user_prompt", data: { text: "hi" } },
    ]);
    expect(items[0]).toMatchObject({ kind: "user", text: "", attachments: [ref] });
    expect(items[1]).not.toHaveProperty("attachments");
  });
});

describe("interruptedNote", () => {
  test("a daemon stop is a warning with a way to continue, anything else stays an error", async () => {
    const { interruptedNote } = await import("./transcript");
    const a = interruptedNote("k", "daemon shutdown during a turn");
    expect(a.tone).toBe("warn");
    expect(a.action).toBe("continue");
    expect(a.text).not.toContain("daemon shutdown");
    const b = interruptedNote("k", "boom");
    expect(b.tone).toBe("error");
    expect(b.action).toBeUndefined();
  });
});

import type { SessionEvent } from "@maalem/protocol";
import { buildTranscript } from "./transcript";

let n = 0;
const ev = (kind: string, data: unknown, ts = 1000 + n): SessionEvent => ({ seq: ++n, ts, kind, data } as SessionEvent);
const upd = (data: Record<string, unknown>, ts?: number) => ev("update", data, ts);
const chunk = (text: string, kind = "agent_message_chunk") => upd({ sessionUpdate: kind, content: { text } });

describe("buildTranscript", () => {
  test("a prompt then streamed chunks become one user item and one agent item", () => {
    const items = buildTranscript([ev("user_prompt", { text: "hi", by: "ana" }), chunk("Hel"), chunk("lo")]);
    expect(items.map((i) => i.kind)).toEqual(["user", "agent"]);
    expect(items[0]).toMatchObject({ text: "hi", by: "ana" });
    expect(items[1]).toMatchObject({ text: "Hello" });
  });
  test("thoughts and answers do not merge, and a tool call splits the stream", () => {
    const items = buildTranscript([chunk("think", "agent_thought_chunk"), chunk("A"), upd({ sessionUpdate: "tool_call", toolCallId: "t1", title: "Read" }), chunk("B")]);
    expect(items.map((i) => i.kind)).toEqual(["thought", "agent", "tool", "agent"]);
  });
  test("tool updates merge into the row, keep diffs by path, strip code fences and stamp the end", () => {
    const items = buildTranscript([
      upd({ sessionUpdate: "tool_call", toolCallId: "t1", title: "Edit", kind: "edit", rawInput: { file: "a" } }, 10),
      upd({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", content: [{ type: "diff", path: "a.ts", oldText: null, newText: "x" }, { type: "content", content: { text: "```\nok\n```" } }] }, 20),
      upd({ sessionUpdate: "tool_call_update", toolCallId: "t1", content: [{ type: "diff", path: "a.ts", oldText: "x", newText: "y" }] }, 30),
      upd({ sessionUpdate: "tool_call_update", toolCallId: "unknown", status: "completed" }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "tool", title: "Edit", toolKind: "edit", status: "completed", output: "ok", startedAt: 10, endedAt: 20, input: { file: "a" } });
    expect((items[0] as { diffs: unknown[] }).diffs).toEqual([{ path: "a.ts", oldText: "x", newText: "y" }]);
  });
  test("a subagent's calls nest under its parent, and its own prose is hidden", () => {
    const items = buildTranscript([
      upd({ sessionUpdate: "tool_call", toolCallId: "p", title: "Task", toolName: "Task" }),
      upd({ sessionUpdate: "tool_call", toolCallId: "c", title: "Grep", parentToolCallId: "p" }),
      upd({ sessionUpdate: "agent_message_chunk", content: { text: "inner" }, parentToolCallId: "p" }),
    ]);
    expect(items).toHaveLength(1);
    expect((items[0] as { children: { id: string }[] }).children.map((c) => c.id)).toEqual(["c"]);
  });
  test("permissions are resolved by their later event", () => {
    const items = buildTranscript([
      ev("permission", { id: "q", toolCall: { title: "Run rm", kind: "execute" }, options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }] }),
      ev("permission_resolved", { id: "q", optionId: "allow", reason: "rule" }),
    ]);
    expect(items[0]).toMatchObject({ kind: "permission", title: "Run rm", resolved: true, chosen: "allow", reason: "rule" });
  });
  test("a normal end of turn is silent, another stop reason is a note, errors are red", () => {
    const items = buildTranscript([ev("turn_end", { stopReason: "end_turn" }), ev("turn_end", { stopReason: "max_tokens" }), ev("error", { message: "boom" })]);
    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ kind: "note", text: "boom", tone: "error" });
  });
  test("the Remote Control banner becomes a notice with its link; plans are kept", () => {
    const items = buildTranscript([chunk("Remote Control connected: https://example.com/x"), upd({ sessionUpdate: "plan", entries: [{ content: "a", status: "pending" }] })]);
    expect(items[0]).toMatchObject({ kind: "notice", url: "https://example.com/x" });
    expect(items[1]).toMatchObject({ kind: "plan" });
  });
  test("unknown kinds and empty logs are harmless", () => {
    expect(buildTranscript([])).toEqual([]);
    expect(buildTranscript([ev("something_new", { a: 1 })])).toEqual([]);
  });

  test("an agent that asks to be signed in again offers its logins, then the login's steps follow", () => {
    const items = buildTranscript([
      ev("error", { message: "Authentication required" }),
      ev("auth_required", { methods: [{ id: "claude-ai-login", name: "Claude Subscription" }, { bad: true }] }),
      ev("auth_login", { method: "claude-ai-login", state: "started", by: "u1" }),
      ev("auth_login", { method: "claude-ai-login", state: "output", text: "Opening browser…" }),
      ev("auth_login", { method: "claude-ai-login", state: "failed", text: "exit code 1" }),
    ]);
    const notes = items.filter((i) => i.kind === "note") as Extract<(typeof items)[number], { kind: "note" }>[];
    expect(notes[1]).toMatchObject({ action: "login", tone: "warn", logins: [{ id: "claude-ai-login", name: "Claude Subscription" }] });
    expect(notes.slice(2).map((n) => n.login)).toEqual(["started", "output", "failed"]);
    expect(notes[3]!.text).toBe("Opening browser…");
    expect(notes[4]).toMatchObject({ tone: "error" });
  });
});

describe("context_lost", () => {
  const lost = () => ev("context_lost", { message: "gone", previous: "x" });
  test("says nothing when there was nothing to lose, and does otherwise", () => {
    expect(buildTranscript([lost()])).toEqual([]);
    expect(buildTranscript([ev("user_prompt", { text: "hi" }), lost()]).map((i) => i.kind)).toEqual(["user", "note"]);
    expect(buildTranscript([ev("adopted", { agent: "a", externalId: "x" }), lost()]).map((i) => i.kind)).toEqual(["note"]);
  });
});

test("an imported conversation is read before what happens here, with keys of its own", () => {
  const entries = [{ seq: 1, ts: 1, kind: "user_prompt", data: { text: "before" } }] as SessionEvent[];
  const items = buildTranscript([ev("adopted", {}), ev("imported", { entries, earlier: 3 }), { ...ev("user_prompt", { text: "after" }), seq: 1 }]);
  expect(items.map((i) => i.kind)).toEqual(["note", "user", "note", "user"]);
  expect(new Set(items.map((i) => i.key)).size).toBe(4);
});

test("what the person wrote in the Claude app is shown as theirs, between the agent's words", () => {
  const chunk = (sessionUpdate: string, content: unknown, messageId?: string) => ev("update", { sessionUpdate, content, messageId });
  const items = buildTranscript([
    chunk("agent_message_chunk", { type: "text", text: "Done." }),
    chunk("user_message_chunk", { type: "text", text: "commit and push" }, "a"),
    chunk("user_message_chunk", { type: "image", data: "" }, "b"),
    chunk("agent_message_chunk", { type: "text", text: "Pushed." }),
    chunk("user_message_chunk", { type: "text", text: "thanks" }, "c"),
  ]);
  expect(items.map((i) => [i.kind, (i as { text: string }).text.replace(/\n.*/, " +")])).toEqual([["agent", "Done."], ["user", "commit and push +"], ["agent", "Pushed."], ["user", "thanks"]]);
});

test("restarts with nothing said between them leave one line each", () => {
  const restart = () => [ev("session_resumed", {}), ev("update", { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Remote Control connected: https://claude.ai/code/x" } })];
  const items = buildTranscript([ev("user_prompt", { text: "go" }), ...restart(), ...restart(), ...restart(), ev("user_prompt", { text: "again" }), ...restart()]);
  expect(items.map((i) => i.kind)).toEqual(["user", "note", "notice", "user", "note", "notice"]);
});

describe("turn changes", () => {
  test("is a card of its own that keeps its entry's seq", () => {
    const parts = [{ mount: "api", from: "a", to: "b", files: [{ path: "x.ts", status: "M" as const, adds: 1, dels: 0 }] }];
    const items = buildTranscript([{ seq: 7, ts: 0, kind: "turn_changes", data: { parts, outside: true } }]);
    expect(items).toMatchObject([{ kind: "changes", seq: 7, outside: true, parts }]);
  });
});

describe("messages between sessions", () => {
  test("a prompt that carried messages names their sessions, not the text; a person's prompt stays a bubble", () => {
    const items = buildTranscript([
      ev("message_received", { id: "m1", from: "s2", fromTitle: "Toasts", direct: true, text: "the API moved", hop: 1 }),
      ev("user_prompt", { text: "Message from session …", origin: { kind: "peer", messages: [{ id: "m1", from: "s2" }, { id: "m9", from: "s3" }], hop: 1 } }),
      ev("user_prompt", { text: "go on", by: "u1" }),
    ]);
    const users = items.filter((i) => i.kind === "user");
    expect(users[0]).toMatchObject({ kind: "user", carried: [{ kind: "message", id: "m1", title: "Toasts", session: "s2", text: "the API moved" }, { id: "m9", title: "", session: "s3" }] });
    expect(users[1]).toMatchObject({ kind: "user", text: "go on", by: "u1" });
    expect((users[1] as { carried?: unknown }).carried).toBeUndefined();
  });
  test("messages and notices stored as plain prompts are told apart, only when no person signed them and never in a conversation from outside", () => {
    const text = 'Message from session "Toasts [app]" (approved by the human):\n\nthe API moved';
    const read = (e: SessionEvent[], o?: { foreign: boolean }) => (buildTranscript(e, o)[0] as { carried?: unknown[] }).carried;
    expect(read([ev("user_prompt", { text })])).toMatchObject([{ kind: "message", title: "Toasts", text: "the API moved" }]);
    expect(read([ev("user_prompt", { text: "[Maalem] Your process was restarted: check." })])).toMatchObject([{ kind: "notice", about: "restarted" }]);
    expect(read([ev("user_prompt", { text, by: "u1" })])).toBeUndefined();
    expect(read([ev("user_prompt", { text })], { foreign: true })).toBeUndefined();
    expect(read([ev("user_prompt", { text: "go on" })])).toBeUndefined();
    expect((buildTranscript([ev("imported", { entries: [{ seq: 1, ts: 0, kind: "user_prompt", data: { text } }] })])[0] as { carried?: unknown }).carried).toBeUndefined();
  });
  test("the notice of a restart takes the place of the line that said the session was resumed", () => {
    const items = buildTranscript([ev("user_prompt", { text: "go", by: "u1" }), ev("session_resumed", {}), ev("user_prompt", { text: "[Maalem] Your process was restarted: check." })]);
    expect(items.map((i) => i.kind)).toEqual(["user", "user"]);
  });
  test("a prompt another session's agent wrote is that session's message", () => {
    expect(buildTranscript([ev("user_prompt", { text: "next step", by: "agent:p1" })])[0]).toMatchObject({ by: "agent:p1", carried: [{ kind: "message", session: "p1", text: "next step" }] });
  });
  test("a message the session sent is one line to its receiver, held or not; old ones without an id are not drawn", () => {
    const items = buildTranscript([
      ev("message_sent", { id: "m2", to: "s2", toTitle: "Toasts", direct: true, text: "x", hop: 1 }),
      ev("message_sent", { id: "m3", to: "s3", direct: false, text: "y", hop: 11, held: "loop" }),
      ev("message_sent", { to: "s3", direct: true, text: "old" }),
    ]);
    expect(items.filter((i) => i.kind === "message")).toEqual([
      expect.objectContaining({ kind: "message", id: "m2", title: "Toasts" }),
      expect.objectContaining({ kind: "message", id: "m3", title: "", session: "s3", held: true }),
    ]);
  });
});

describe("messages between sessions: older or partial logs", () => {
  test("a peer origin naming no message leaves the prompt a bubble, so its text is not lost", () => {
    const items = buildTranscript([ev("user_prompt", { text: "hello from far", origin: { kind: "peer", messages: [{ from: "s2" }], hop: 1 } })]);
    const u = items.find((i) => i.kind === "user") as { text: string; carried?: unknown };
    expect(u.text).toBe("hello from far");
    expect(u.carried).toBeUndefined();
  });
  test("an unknown title stays empty with the session's id, for the page to name it", () => {
    const items = buildTranscript([
      ev("user_prompt", { text: "x", origin: { kind: "peer", messages: [{ id: "m1", from: "s2" }], hop: 1 } }),
      ev("message_sent", { id: "m2", to: "s3", direct: true, text: "y", hop: 1 }),
    ]);
    expect(items.find((i) => i.kind === "user")).toMatchObject({ carried: [{ id: "m1", title: "", session: "s2", text: "x" }] });
    expect(items.find((i) => i.kind === "message")).toMatchObject({ id: "m2", title: "", session: "s3" });
  });
});

describe("what agents do to other sessions", () => {
  const e = (seq: number, kind: string, data: unknown) => ({ seq, ts: seq, kind, data });
  test("the parent shows the sub-sessions it started and each request; a request that waited ends where it was asked, approved, refused or failed", () => {
    const items = buildTranscript([
      e(1, "agent_action", { id: "h1", action: "create", by: "agent:p", onBehalfOf: "u1", held: "h1" }),
      e(2, "session_spawned", { id: "c1", key: "k", by: "agent:p", onBehalfOf: "u1" }),
      e(3, "agent_action", { id: "h1", action: "create", by: "agent:p", onBehalfOf: "u1", approvedBy: "u2", message: "Started session c1." }),
      e(4, "agent_action", { id: "x2", action: "stop", target: "c1", by: "agent:p", onBehalfOf: "u1", message: "Stopped" }),
      e(5, "agent_action", { id: "x3", action: "close", target: "c1", by: "agent:p", onBehalfOf: "u1", failed: true, message: "Removing it would lose work" }),
      e(6, "agent_action", { id: "h4", action: "pr_merge", target: "c1", by: "agent:p", onBehalfOf: "u1", held: "h4" }),
      e(7, "agent_action", { id: "h5", action: "prompt", target: "c1", by: "agent:p", onBehalfOf: "u1", held: "h5" }),
      e(8, "agent_action", { id: "h4", action: "pr_merge", target: "c1", by: "agent:p", onBehalfOf: "u1", approvedBy: "u2", failed: true, message: "facts changed" }),
      e(9, "handoff_decided", { handoffId: "h5", kind: "action", decision: "reject", by: "u1" }),
      e(10, "agent_action", { id: "x6", action: "create", by: "agent:p", onBehalfOf: "u1", message: "Started session c2." }),
    ] as SessionEvent[]);
    expect(items.map((i) => i.kind === "agentAction" && [i.role, i.id ?? i.session])).toEqual([["done", "h1"], ["spawned", "c1"], ["done", "x2"], ["failed", "x3"], ["failed", "h4"], ["refused", "h5"]]);
    expect(items[0]).toMatchObject({ key: "1", action: "create", approvedBy: "u2" }); // in place: the held row's key, the approver kept
    expect(items[4]).toMatchObject({ key: "6", action: "pr_merge", approvedBy: "u2", message: "facts changed" });
    expect(items[5]).toMatchObject({ key: "7", action: "prompt", session: "c1" });
  });
  test("an approved request says who let it run", () => {
    const [item] = buildTranscript([e(1, "agent_action", { id: "h", action: "deliver", target: "c1", by: "agent:p", onBehalfOf: "u1", approvedBy: "u2", message: "Pushed" })] as SessionEvent[]);
    expect(item).toMatchObject({ role: "done", approvedBy: "u2" });
  });
  test("the sub-session says which session started it, for whom", () => {
    const [item] = buildTranscript([e(1, "spawned", { parent: "p", by: "agent:p", onBehalfOf: "u1", key: "k" })] as SessionEvent[]);
    expect(item).toMatchObject({ kind: "agentAction", role: "spawnedBy", session: "p", onBehalfOf: "u1" });
  });
});

test("two answers with nothing between them are two, one in pieces is one", () => {
  const said = (seq: number, messageId: string | undefined, text: string): SessionEvent => ({ seq, ts: seq, kind: "update", data: { sessionUpdate: "agent_message_chunk", ...(messageId ? { messageId } : {}), content: { type: "text", text } } });
  const texts = (l: SessionEvent[]) => buildTranscript(l).map((i) => ("text" in i ? i.text : i.kind));
  expect(texts([said(1, "a", "It is "), said(2, "a", "yours."), said(3, "b", "The plan is back.")])).toEqual(["It is yours.", "The plan is back."]);
  expect(texts([said(1, undefined, "It is "), said(2, undefined, "yours.")])).toEqual(["It is yours."]); // an agent that names none
});

describe("a context summed up by the agent", () => {
  const up = (seq: number, data: object): SessionEvent => ({ seq, ts: seq, kind: "update", data });
  const start = up(2, { sessionUpdate: "tool_call", toolCallId: "c", title: "Compact conversation", kind: "think", status: "in_progress", toolName: "compact" });
  test("is a line of its own, not one more action: under way, then with its figures", () => {
    expect(buildTranscript([start])).toEqual([{ kind: "compaction", key: "2", id: "c", state: "running" }]);
    const done = [start, up(3, { sessionUpdate: "tool_call_update", toolCallId: "c", status: "completed", toolName: "compact" }), up(4, { sessionUpdate: "tool_call_update", toolCallId: "c", toolName: "compact", rawOutput: { trigger: "automatic", preTokens: 467713, postTokens: 34677 } })];
    expect(buildTranscript(done)).toEqual([{ kind: "compaction", key: "2", id: "c", state: "done", before: 467713, after: 34677 }]);
    expect(buildTranscript(done, { whole: 10 })).toHaveLength(1); // in the older part too
  });
  test("does not stay under way when the turn was cut short", () => {
    expect(buildTranscript([start, { seq: 3, ts: 3, kind: "turn_end", data: { stopReason: "end_turn" } }])).toMatchObject([{ state: "failed" }]);
  });
  test("says when it failed", () => {
    expect(buildTranscript([start, up(3, { sessionUpdate: "tool_call_update", toolCallId: "c", status: "failed", toolName: "compact" })])).toMatchObject([{ state: "failed" }]);
  });
});

describe("an older conversation whose actions were not loaded", () => {
  const up = (seq: number, data: object): SessionEvent => ({ seq, ts: seq, kind: "update", data });
  const said = (seq: number, text: string) => up(seq, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
  const call = (seq: number, o = {}) => up(seq, { sessionUpdate: "tool_call", toolCallId: `t${seq}`, title: "Terminal", status: "pending", ...o });
  const log = [{ seq: 1, ts: 1, kind: "user_prompt", data: { text: "go", by: "u" } }, said(2, "I look."), call(3), call(4), call(5, { parentToolCallId: "t4" }), said(6, "Found."), call(7), said(8, "Done.")];
  test("shows what was said, and only counts what was done", () => {
    expect(buildTranscript(log, { whole: 7 }).map((i) => (i.kind === "skipped" ? i.count : "text" in i ? i.text : i.kind))).toEqual(["go", "I look.", 2, "Found.", "tool", "Done."]);
  });
  test("counts nothing once everything is there", () => {
    expect(buildTranscript(log).filter((i) => i.kind === "skipped")).toEqual([]);
  });
});
