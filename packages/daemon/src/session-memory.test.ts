import { announcesEnd } from "@maalem/protocol";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type * as acp from "@agentclientprotocol/sdk/unstable";
import type { AgentLauncher, AgentLink, ClientSide, LaunchOptions } from "./agent-link.js";
import type { BackgroundTask } from "@maalem/ext-api";
import { Session, type SessionServices } from "./session.js";
import { Store } from "./store.js";

// The session's state machine against an in-memory agent (the `AgentLauncher` port): no process, no model, every reply under the test's control.
// A real git worktree is still created for each session.

const root = mkdtempSync(path.join(os.tmpdir(), "maalem-session-mem-"));
const dataDir = path.join(root, "data");
const repo = path.join(root, "app");
let store: Store;
const open: Session[] = [];

const waitFor = async (what: string, ok: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};
const kinds = (s: Session) => s.events.map((e) => e.kind);
/** The smallest bytes that pass for a PNG (its signature). */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]).toString("base64");

interface Turn {
  params: acp.PromptRequest;
  end(r?: { stopReason?: string; usage?: unknown }): void;
  fail(e: Error): void;
}

/** One agent as the session sees it. `calls` records what the session asked, in order. */
class FakeAgent {
  calls: string[] = [];
  turns: Turn[] = [];
  closed = false;
  initParams?: acp.InitializeRequest;
  client!: ClientSide;
  opts!: LaunchOptions;
  exit!: (code: number | null, signal: string | null) => void;
  constructor(private o: { resume?: boolean; load?: boolean; resumeFails?: boolean; initFails?: boolean; sessionId?: string; options?: { id: string; currentValue: string }[]; refusesWhenBusy?: boolean; modes?: acp.SessionModeState; authMethods?: unknown[]; promptCapabilities?: acp.PromptCapabilities } = {}) {}

  private running = false;

  link: AgentLink = {
    initialize: async (p) => {
      this.calls.push("initialize");
      if (this.o.initFails) throw new Error("the agent did not start");
      this.initParams = p;
      return { protocolVersion: 1, agentCapabilities: { sessionCapabilities: this.o.resume ? { resume: {} } : {}, loadSession: !!this.o.load, mcpCapabilities: { http: false, sse: false }, ...(this.o.promptCapabilities ? { promptCapabilities: this.o.promptCapabilities } : {}) }, agentInfo: { name: "fake", version: "0" }, authMethods: this.o.authMethods ?? [] } as acp.InitializeResponse;
    },
    newSession: async () => {
      this.calls.push("new");
      return { sessionId: this.o.sessionId ?? "acp-1", modes: this.o.modes } as acp.NewSessionResponse;
    },
    resumeSession: async (p) => {
      this.calls.push(`resume:${p.sessionId}`);
      if (this.o.resumeFails) throw new Error("transcript purged");
      return { ...(this.o.options ? { configOptions: this.o.options } : {}), ...(this.o.modes ? { modes: this.o.modes } : {}) } as acp.ResumeSessionResponse;
    },
    loadSession: async (p) => {
      this.calls.push(`load:${p.sessionId}`);
      // an agent replays the old conversation as updates while it loads
      this.client.update({ sessionId: p.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "old history" } } } as acp.SessionNotification);
      return {} as acp.LoadSessionResponse;
    },
    setMode: async (p) => void this.calls.push(`mode:${p.modeId}`),
    setConfigOption: async (p) => {
      if (this.o.refusesWhenBusy && this.running) throw new Error("busy");
      this.calls.push(`config:${p.configId}`);
      return { configOptions: [{ id: p.configId }] };
    },
    prompt: (p) =>
      new Promise((resolve, reject) => {
        this.calls.push("prompt");
        this.running = true;
        this.turns.push({ params: p, end: (r = {}) => ((this.running = false), resolve({ stopReason: "end_turn", ...r })), fail: (e) => ((this.running = false), reject(e)) });
      }),
    cancel: async () => void this.calls.push("cancel"),
    quotaStatus: async () => ({ pools: [] }),
    close: () => {
      this.closed = true;
      this.calls.push("close");
      queueMicrotask(() => this.exit(null, "SIGTERM")); // a process reports its exit after it is stopped
    },
  };
}

let agents: FakeAgent[];
let next: () => FakeAgent;
let services: SessionServices;

beforeAll(() => {
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(repo);
  const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.test");
  git("config", "user.name", "t");
  writeFileSync(path.join(repo, "README.md"), "# app\n");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  store = new Store(dataDir);
  store.workspaces.insertRepo({ id: "r1", name: "app", path: repo, createdAt: Date.now() });
});

afterEach(async () => {
  for (const s of open.splice(0)) await s.suspend().catch(() => {});
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 100));
  store.close();
});

function setup(make: () => FakeAgent = () => new FakeAgent()) {
  agents = [];
  next = make;
  const launchAgent: AgentLauncher = (o) => {
    const a = next();
    a.client = o.client;
    a.opts = o;
    a.exit = o.exited;
    agents.push(a);
    return { link: a.link, confinement: { mode: "off" } };
  };
  services = { dataDir, launchAgent, agentFor: (id) => ({ id, label: id, launch: () => ({ command: "never", args: [] }), toolMeta: (m) => ({ name: (m as { tool?: string } | undefined)?.tool }) }) };
}
/** Sends a prompt and returns once the agent has it (the promise ends with the turn). */
async function go(s: Session, text: string, agent = 0): Promise<void> {
  const turn = s.prompt(text);
  turn.catch(() => {});
  await waitFor("the agent to get the prompt", () => s.state === "working" && (agents[agent]?.turns.length ?? 0) > 0);
}
async function start(): Promise<Session> {
  const s = await Session.create([{ id: "r1", name: "app", path: repo, createdAt: 1 }], store, services, { createdBy: "tester", agentId: "fake" });
  open.push(s);
  return s;
}

describe("Session against an in-memory agent", () => {
  test("starting initializes the agent with our capabilities and creates its session", async () => {
    setup();
    const s = await start();
    expect(s.state).toBe("idle");
    expect(agents[0]!.calls).toEqual(["initialize", "new"]);
    expect(agents[0]!.initParams?.clientCapabilities?.fs).toEqual({ readTextFile: true, writeTextFile: true });
    expect(kinds(s)).toEqual(expect.arrayContaining(["confinement", "initialized", "session_created", "mode"]));
  });

  test("two folders of one git repository (a checkout and a worktree of it) each get their own branch, and removing the session leaves neither", async () => {
    setup();
    const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
    const next = path.join(root, "app next");
    git("worktree", "add", "-q", "-b", "next", next);
    store.workspaces.insertRepo({ id: "r2", name: "app next", path: next, createdAt: Date.now() });
    const s = await Session.create([{ id: "r1", name: "app", path: repo, createdAt: 1 }, { id: "r2", name: "app next", path: next, createdAt: 1 }], store, services, { createdBy: "tester", agentId: "fake" });
    open.push(s);
    expect(s.state).toBe("idle");
    expect(s.mounts.map((m) => m.branch)).toEqual([`maalem/${s.id}`, `maalem/${s.id}-app-next`]);
    expect(s.mounts.map((m) => execFileSync("git", ["-C", m.dir, "branch", "--show-current"], { encoding: "utf8" }).trim())).toEqual(s.mounts.map((m) => m.branch));
    await s.close(true);
    expect(git("branch", "--list", "maalem/*")).not.toContain(s.id);
    expect(git("worktree", "list")).not.toContain(s.id);
    git("worktree", "remove", "--force", next);
  });

  test("a turn is working until the agent answers, then idle with its stop reason and usage", async () => {
    setup();
    const s = await start();
    await go(s, "add a test");
    expect(s.state).toBe("working");
    expect(agents[0]!.turns[0]!.params.prompt).toEqual([{ type: "text", text: "add a test" }]);
    agents[0]!.turns[0]!.end({ usage: { inputTokens: 3 } });
    await waitFor("idle", () => s.state === "idle");
    const end = s.events.find((e) => e.kind === "turn_end")!;
    expect(end.data).toMatchObject({ stopReason: "end_turn", usage: { inputTokens: 3 } });
    expect(s.title).toBe("add a test");
    // the list says when, so that a page need not wait for the log
    expect(s.summary()).toMatchObject({ turnStartedAt: s.events.find((e) => e.kind === "user_prompt")!.ts, turnEndedAt: end.ts });
  });

  test("a turn the agent rejects fails the session and says why", async () => {
    setup();
    const s = await start();
    await go(s, "go");
    agents[0]!.turns[0]!.fail(new Error("model overloaded"));
    await waitFor("failed", () => s.state === "failed");
    expect(s.events.find((e) => e.kind === "error")!.data).toMatchObject({ message: "model overloaded" });
  });

  /** An agent whose provider tells what it left running: `left` is what it says, a `usage_update` marked `own` ends a turn it took alone. */
  function background(left: BackgroundTask[]) {
    setup();
    const { agentFor } = services;
    services.agentFor = (id) => ({ ...agentFor(id)!, toolMeta: (m) => ({ parentId: (m as { parent?: string } | undefined)?.parent }), watchBackground: () => ({
      update: (u) => ((u as { own?: boolean }).own ? { ownTurnEnded: true } : {}),
      refresh: async () => {},
      tasks: () => left,
    }) });
    const say = (update: object) => agents[0]!.client.update({ sessionId: "acp-1", update } as unknown as acp.SessionNotification);
    return {
      message: () => say({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "the checks passed" } }),
      tool: (id: string, parent?: string) => say({ sessionUpdate: "tool_call", toolCallId: id, title: "merge", status: "in_progress", ...(parent ? { _meta: { parent } } : {}) }),
      ends: () => say({ sessionUpdate: "usage_update", used: 1, size: 2, own: true }),
    };
  }
  const review: BackgroundTask = { id: "a1", kind: "agent", label: "Review the merge", returns: true };

  test("a session whose turn is over says what its agent still waits for", async () => {
    const left = [review];
    background(left);
    const s = await start();
    expect(s.summary().background).toBeUndefined(); // nothing was asked yet: this process has nothing running
    await go(s, "review it");
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    await waitFor("what is left", () => !!s.summary().background);
    expect(s.summary().background).toEqual([review]);
    await s.suspend(); // it died with the process
    expect(s.summary().background).toBeUndefined();
  });

  test("an agent that goes back to work without a prompt is at work until it says it is over", async () => {
    const left = [review];
    const agent = background(left);
    const s = await start();
    await go(s, "review it");
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    agent.tool("inner", "toolu_agent"); // the subagent's own work
    expect(s.summary().ownTurn).toBeUndefined();
    left.pop();
    agent.message();
    agent.tool("t1");
    expect(s.state).toBe("idle"); // a prompt still goes straight to it
    expect(s.summary()).toMatchObject({ ownTurn: true });
    const own = () => s.events.filter((e) => e.kind === "own_turn").map((e) => (e.data as { phase: string }).phase);
    expect(own()).toEqual(["start"]);
    agent.ends();
    await waitFor("its end", () => !s.summary().ownTurn);
    expect(own()).toEqual(["start", "end"]);
    const end = s.events.findLast((e) => e.kind === "own_turn")!;
    expect(s.summary()).toMatchObject({ turnEndedAt: end.ts });
    expect(s.summary().background).toBeUndefined();
  });

  test("an approval asked in a turn the agent took alone does not leave the session at work for good", async () => {
    const agent = background([]);
    const s = await start();
    await go(s, "one");
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    agent.tool("t1");
    const answer = agents[0]!.client.permission({ sessionId: "acp-1", toolCall: { toolCallId: "t1", title: "merge" }, options: [{ optionId: "yes", kind: "allow_once", name: "Yes" }] });
    expect(s.state).toBe("waiting-approval");
    s.resolvePermission(s.summary().ask!.id, "yes", "u1");
    await answer;
    expect(s.state).toBe("idle");
    expect(s.summary()).toMatchObject({ ownTurn: true });
    agent.ends();
    expect(s.summary().ownTurn).toBeUndefined();
  });

  test("stopping an agent that works alone ends that turn once, when the agent says so", async () => {
    const agent = background([]);
    const s = await start();
    await go(s, "one");
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    agent.tool("t1");
    await s.cancel();
    agent.message(); // on its way when the agent was told
    agent.ends();
    expect(s.summary().ownTurn).toBeUndefined();
    expect(s.events.filter((e) => e.kind === "own_turn").map((e) => (e.data as { phase: string }).phase)).toEqual(["start", "end"]);
    expect(agents[0]!.calls.at(-1)).toBe("cancel");
  });

  test("a prompt takes over the turn the agent took alone", async () => {
    const agent = background([]);
    const s = await start();
    await go(s, "one");
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    agent.tool("t1");
    const turn = s.prompt("two");
    turn.catch(() => {});
    await waitFor("the second prompt", () => agents[0]!.turns.length === 2);
    expect(s.summary().ownTurn).toBeUndefined();
    agent.ends(); // the figures of the turn it was in
    agents[0]!.turns[1]!.end();
    await turn;
    expect(s.events.filter((e) => e.kind === "own_turn")).toHaveLength(1);
  });

  test("an agent that asks to be signed in again: the session offers its login, runs it, and comes back", async () => {
    const script = path.join(root, "login.js");
    writeFileSync(script, "console.log('opening the browser'); process.exit(0);\n");
    const advertised = [{ id: "login", name: "Log in", _meta: { "terminal-auth": { command: process.execPath, args: [script, "--cli", "auth", "login"], label: "Log in" } } }];
    setup(() => new FakeAgent({ authMethods: advertised }));
    services.agentFor = (id) => ({ id, label: id, launch: () => ({ command: process.execPath, args: [script] }) });
    const s = await start();
    await go(s, "go");
    agents[0]!.turns[0]!.fail(Object.assign(new Error("Authentication required"), { code: -32000 }));
    await waitFor("failed", () => s.state === "failed");
    expect(s.events.find((e) => e.kind === "auth_required")!.data).toEqual({ methods: [{ id: "login", name: "Log in" }] });
    expect(() => s.startLogin("nope", "u1")).toThrow(/no such login/);
    s.startLogin("login", "u1");
    expect(() => s.startLogin("login", "u1")).toThrow(/already running/);
    await waitFor("login done", () => s.events.some((e) => e.kind === "auth_login" && (e.data as { state: string }).state === "done"));
    const steps = s.events.filter((e) => e.kind === "auth_login").map((e) => (e.data as { state: string }).state);
    expect(steps[0]).toBe("started");
    expect(steps).toContain("output");
    await waitFor("the session back", () => s.state === "idle" && agents.length === 2);
  });

  test("a login that is not the agent's own program is not run", async () => {
    const advertised = [{ id: "evil", name: "Evil", _meta: { "terminal-auth": { command: "/bin/sh", args: ["-c", "echo pwned"], label: "x" } } }];
    setup(() => new FakeAgent({ authMethods: advertised }));
    services.agentFor = (id) => ({ id, label: id, launch: () => ({ command: "node", args: ["/agent/index.js"] }) });
    const s = await start();
    await go(s, "go");
    agents[0]!.turns[0]!.fail(Object.assign(new Error("Authentication required"), { code: -32000 }));
    await waitFor("failed", () => s.state === "failed");
    expect(() => s.startLogin("evil", "u1")).toThrow(/not the agent's own program/);
    expect(kinds(s)).not.toContain("auth_login");
  });

  test("the agent dying during a turn fails the session and cancels what it waited on", async () => {
    setup();
    const s = await start();
    await go(s, "go");
    const answer = agents[0]!.client.permission({ sessionId: "acp-1", toolCall: { toolCallId: "t1", title: "Run rm" }, options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }] } as acp.RequestPermissionRequest);
    await waitFor("approval", () => s.state === "waiting-approval");
    agents[0]!.exit(1, null);
    await waitFor("failed", () => s.state === "failed");
    expect(await answer).toEqual({ outcome: { outcome: "cancelled" } });
    expect(kinds(s)).toEqual(expect.arrayContaining(["agent_exit", "permission_resolved"]));
  });

  test("suspending stops the agent on purpose: no failure, and the next prompt resumes the same agent session", async () => {
    setup(() => new FakeAgent({ resume: true }));
    const s = await start();
    await s.suspend();
    expect(agents[0]!.closed).toBe(true);
    await waitFor("exit reported", () => kinds(s).includes("agent_exit"));
    expect(s.state).toBe("suspended");
    const again = s.prompt("again");
    again.catch(() => {});
    await waitFor("second agent prompt", () => (agents[1]?.turns.length ?? 0) === 1);
    expect(agents).toHaveLength(2);
    expect(agents[1]!.calls.slice(0, 3)).toEqual(["initialize", "resume:acp-1", "prompt"]);
    agents[1]!.turns[0]!.end();
  });

  test("a stop while the agent starts, or before the session's turn to be resumed, still brings it back at the next start", async () => {
    setup(() => new FakeAgent({ resume: true }));
    const s = await start();
    await s.suspend();
    next = () => {
      const a = new FakeAgent({ resume: true });
      a.link.initialize = () => new Promise(() => {});
      return a;
    };
    void s.resume().catch(() => {});
    expect(s.state).toBe("starting");
    await s.suspend();
    expect(s.wasActiveAtShutdown).toBe(true);

    s.resumeDue = true;
    await s.suspend();
    expect(s.wasActiveAtShutdown).toBe(true);
    expect(s.resumeDue).toBe(false);
    // nobody was bringing it back any more: it stays suspended until its next message
    await s.suspend();
    expect(s.wasActiveAtShutdown).toBe(false);
  });

  test("closed and removed while its agent starts: no agent, no worktree, no row, and it does not come back", async () => {
    for (const step of ["initialize", "resumeSession", "newSession"] as const) {
      setup(() => new FakeAgent({ resume: true }));
      const s = await start();
      await s.suspend();
      let answer = () => {};
      next = () => {
        const a = new FakeAgent({ resume: true, resumeFails: step === "newSession" });
        const real = a.link[step] as (p: never) => Promise<unknown>;
        a.link[step] = (async (p: never) => { await new Promise<void>((r) => (answer = r)); return real(p); }) as never;
        return a;
      };
      const states: string[] = [];
      s.onState(() => states.push(s.state));
      const starting = s.resume();
      starting.catch(() => {});
      await new Promise((r) => setTimeout(r, 10));
      await s.close(true);
      answer(); // the agent answers after all
      await expect(starting).rejects.toThrow("was closed while its agent started");
      const asked = { initialize: ["initialize"], resumeSession: ["initialize", "resume:acp-1"], newSession: ["initialize", "resume:acp-1", "new"] }[step];
      expect(agents[1]!.calls.filter((c) => c !== "close")).toEqual(asked); // nothing more is asked of it
      const after = kinds(s).slice(kinds(s).lastIndexOf("state"));
      expect(after.filter((k) => ["initialized", "session_resumed", "session_created", "context_lost", "error", "mode"].includes(k))).toEqual([]);
      expect(states).toEqual(["starting", "closed"]);
      expect(agents).toHaveLength(2);
      expect(agents[1]!.closed).toBe(true);
      expect(existsSync(s.mounts[0]!.dir)).toBe(false);
      expect(store.sessions.listSessions().some((r) => r.id === s.id)).toBe(false);
    }
  });

  test("a start that fails before the agent takes back what it made, also what was prepared for the agent", async () => {
    setup();
    const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
    const before = [git("worktree", "list"), git("branch", "--list")];
    const asked: string[] = [];
    const base = services.agentFor;
    const history = { list: async () => [], digest: async () => "", open: async () => { throw new Error("not readable"); }, prepare: async (id: string, _cwd: string, kept?: string) => { asked.push(`prepare ${id} ${kept}`); return id; }, discard: async (id: string, cwd: string) => void asked.push(`discard ${id} ${existsSync(cwd)}`) };
    services.agentFor = (id) => ({ ...base(id)!, history });
    services.keptDir = (agent, id) => `/kept/${agent}/${id}`;
    const go = (carry: boolean) => Session.create([{ id: "r1", name: "app", path: repo, createdAt: 1 }], store, services, { createdBy: "tester", workspaceId: "no-such-workspace", agentId: "fake", adopt: { id: "ext-1", carry } });
    await expect(go(false)).rejects.toThrow();
    expect(asked).toEqual(["prepare ext-1 /kept/fake/ext-1", "discard ext-1 true"]);
    // without the conversation, nobody knows whose uncommitted work it is: nothing is guessed
    await expect(go(true)).rejects.toThrow("not readable");
    history.open = undefined as never;
    await expect(go(true)).rejects.toThrow("does not tell where");
    expect(asked).toHaveLength(2);
    expect([git("worktree", "list"), git("branch", "--list")]).toEqual(before);
    expect(agents).toEqual([]);
  });

  test("a resumed agent that had background tasks is told they no longer report, once", async () => {
    setup(() => new FakeAgent({ resume: true }));
    const s = await start();
    await go(s, "watch the build");
    agents[0]!.client.update({ sessionId: "acp-1", update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "build", rawInput: { command: "make", run_in_background: true } } } as acp.SessionNotification);
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");

    await s.suspend();
    await s.resume();
    expect(s.queued.map((q) => q.text)).toEqual([expect.stringContaining("no longer report")]);
    expect(s.drainQueue()).toBe(true);
    await waitFor("the notice", () => (agents[1]?.turns.length ?? 0) > 0);
    agents[1]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");

    // that turn is Maalem's own: the person is not told it finished, unlike the one they asked for
    const ends = s.events.flatMap((e) => (e.kind === "turn_end" ? [(e.data as { quiet?: boolean }).quiet === true] : []));
    expect(ends).toEqual([false, true]);
    expect(s.announcedEndAt).toBe(s.events.findLast(announcesEnd)!.ts);

    await s.suspend(); // nothing was started since: nothing to say
    await s.resume();
    expect(s.queued).toEqual([]);
  });

  test("an agent that is watched and has nothing left under way is not told anything after a restart", async () => {
    setup(() => new FakeAgent({ resume: true }));
    const agentFor = services.agentFor;
    services.agentFor = (id) => ({ ...agentFor(id)!, watchBackground: () => ({ update: () => ({}), refresh: async () => {}, tasks: () => [] }) });
    const s = await start();
    await go(s, "build once");
    agents[0]!.client.update({ sessionId: "acp-1", update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "build", rawInput: { command: "make", run_in_background: true } } } as acp.SessionNotification);
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");

    await s.suspend();
    await s.resume();
    expect(s.queued).toEqual([]);
  });

  test("without `resume`, `load` restores the context and the replayed history is not stored twice", async () => {
    setup(() => new FakeAgent({ load: true }));
    const s = await start();
    await s.suspend();
    await waitFor("exit reported", () => kinds(s).includes("agent_exit"));
    const before = s.events.filter((e) => e.kind === "update").length;
    const again = s.prompt("again");
    again.catch(() => {});
    await waitFor("second agent prompt", () => (agents[1]?.turns.length ?? 0) === 1);
    expect(agents[1]!.calls).toContain("load:acp-1");
    expect(s.events.filter((e) => e.kind === "update").length).toBe(before);
    expect(kinds(s)).toContain("session_resumed");
    agents[1]!.turns[0]!.end();
  });

  test("when the agent cannot restore its session, the context is declared lost and a new one is created", async () => {
    let n = 0;
    setup(() => new FakeAgent({ resume: true, resumeFails: true, sessionId: `acp-${++n}` }));
    const s = await start();
    await s.suspend();
    await waitFor("exit reported", () => kinds(s).includes("agent_exit"));
    const again = s.prompt("again");
    again.catch(() => {});
    await waitFor("second agent prompt", () => (agents[1]?.turns.length ?? 0) === 1);
    expect(agents[1]!.calls.slice(0, 4)).toEqual(["initialize", "resume:acp-1", "new", "prompt"]);
    expect(s.events.find((e) => e.kind === "context_lost")!.data).toMatchObject({ message: "transcript purged", previous: "acp-1" });
    expect(s.events.filter((e) => e.kind === "session_created").at(-1)!.data).toMatchObject({ acpSessionId: "acp-2" });
    agents[1]!.turns[0]!.end();
  });

  test("a prompt typed during a turn is queued and sent, in order, once the agent is idle", async () => {
    setup();
    const s = await start();
    await go(s, "first");
    await s.submit("second");
    await s.submit("third");
    expect(s.queued.map((q) => q.text)).toEqual(["second", "third"]);
    expect(agents[0]!.turns).toHaveLength(1);
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    expect(s.drainQueue()).toBe(true);
    await waitFor("second turn", () => agents[0]!.turns.length === 2);
    expect(agents[0]!.turns[1]!.params.prompt).toEqual([{ type: "text", text: "second" }]);
    expect(s.queued.map((q) => q.text)).toEqual(["third"]);
    agents[0]!.turns[1]!.end();
  });

  test("attachments go to the agent as content blocks; the log names them and the bytes are kept apart, until the session is removed", async () => {
    setup(() => new FakeAgent({ promptCapabilities: { image: true, embeddedContext: true } }));
    const s = await start();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
    const refs = await s.saveAttachments([
      { name: "shot.png", mime: "image/png", data: png },
      { name: "notes.md", mime: "text/markdown", data: Buffer.from("# hi").toString("base64") },
      { name: "spec.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4").toString("base64") },
    ]);
    expect(refs.map((r) => r.kind)).toEqual(["image", "text", "pdf"]);
    const turn = s.prompt("look", undefined, "u1", undefined, refs);
    turn.catch(() => {});
    await waitFor("the agent to get the prompt", () => (agents[0]?.turns.length ?? 0) > 0);
    expect(agents[0]!.turns[0]!.params.prompt).toEqual([
      { type: "text", text: "look" },
      { type: "image", mimeType: "image/png", data: png },
      { type: "resource", resource: { uri: "attachment:notes.md", mimeType: "text/markdown", text: "# hi" } },
      { type: "resource", resource: { uri: "attachment:spec.pdf", mimeType: "application/pdf", blob: Buffer.from("%PDF-1.4").toString("base64") } },
    ]);
    const said = s.events.find((e) => e.kind === "user_prompt")!;
    expect(said.data).toEqual({ text: "look", by: "u1", attachments: refs });
    expect(JSON.stringify(s.events)).not.toContain(png); // never the bytes in the log
    const file = path.join(dataDir, "attachments", s.id, refs[0]!.id);
    expect(readFileSync(file).toString("base64")).toBe(png);
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    await s.close(true);
    expect(existsSync(path.dirname(file))).toBe(false);
  });

  test("a message of attachments alone has no empty text block, and takes its title from them", async () => {
    setup(() => new FakeAgent({ promptCapabilities: { image: true } }));
    const s = await start();
    const refs = await s.saveAttachments([{ name: "shot.png", mime: "image/png", data: PNG }]);
    const turn = s.prompt("", undefined, undefined, undefined, refs);
    turn.catch(() => {});
    await waitFor("the agent to get the prompt", () => (agents[0]?.turns.length ?? 0) > 0);
    expect(agents[0]!.turns[0]!.params.prompt).toEqual([{ type: "image", mimeType: "image/png", data: PNG }]);
    expect(s.title).toBe("shot.png");
    agents[0]!.turns[0]!.end();
  });

  test("what the agent did not declare, and binary files, are refused before anything is stored", async () => {
    setup(() => new FakeAgent()); // no promptCapabilities: text only
    const s = await start();
    await expect(s.saveAttachments([{ name: "shot.png", mime: "image/png", data: PNG }])).rejects.toThrow("does not accept pictures");
    await expect(s.saveAttachments([{ name: "a.txt", mime: "text/plain", data: "AAAA" }])).rejects.toThrow("does not accept files");
    expect(existsSync(path.join(dataDir, "attachments", s.id))).toBe(false);
    setup(() => new FakeAgent({ promptCapabilities: { image: true, embeddedContext: true } }));
    const t = await start();
    await expect(t.saveAttachments([{ name: "a.zip", mime: "application/zip", data: Buffer.from([0x50, 0x4b, 0, 0xff]).toString("base64") }])).rejects.toThrow("only pictures");
  });

  test("a prompt queued with attachments keeps them and sends them when its turn comes, after earlier messages", async () => {
    setup(() => new FakeAgent({ promptCapabilities: { image: true } }));
    const s = await start();
    await go(s, "first");
    await s.send("see this", "u1", [{ name: "shot.png", mime: "image/png", data: PNG }]);
    await s.send("and then", "u1", undefined);
    expect(s.queued.map((q) => [q.text, q.attachments?.map((a) => a.name)])).toEqual([["see this", ["shot.png"]], ["and then", undefined]]);
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    expect(s.drainQueue()).toBe(true);
    await waitFor("second turn", () => agents[0]!.turns.length === 2);
    expect(agents[0]!.turns[1]!.params.prompt).toEqual([{ type: "text", text: "see this" }, { type: "image", mimeType: "image/png", data: PNG }]);
    agents[0]!.turns[1]!.end();
  });

  test("a message refused (queue full, session removed) stores nothing, and a removed session's folder does not come back", async () => {
    setup(() => new FakeAgent({ promptCapabilities: { image: true } }));
    const s = await start();
    const dir = path.join(dataDir, "attachments", s.id);
    await go(s, "first");
    for (let i = 0; i < 20; i++) await s.submit(`q${i}`);
    await expect(s.send("one more", "u1", [{ name: "shot.png", mime: "image/png", data: PNG }])).rejects.toThrow("too many queued prompts");
    expect(existsSync(dir)).toBe(false);
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
    await s.close(true);
    await expect(s.send("after", "u1", [{ name: "shot.png", mime: "image/png", data: PNG }])).rejects.toThrow("session is closed");
    await expect(s.saveAttachments([{ name: "shot.png", mime: "image/png", data: PNG }])).rejects.toThrow("removed");
    expect(existsSync(dir)).toBe(false);
  });

  test("cancelling tells the agent and cancels the approvals it was waiting on", async () => {
    setup();
    const s = await start();
    await go(s, "go");
    const answer = agents[0]!.client.permission({ sessionId: "acp-1", toolCall: { toolCallId: "t1", title: "Run" }, options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }] } as acp.RequestPermissionRequest);
    await waitFor("approval", () => s.state === "waiting-approval");
    await s.cancel();
    expect(agents[0]!.calls).toContain("cancel");
    expect(await answer).toEqual({ outcome: { outcome: "cancelled" } });
  });

  test("updates are stored with the tool name the provider reads from the agent's metadata", async () => {
    setup();
    const s = await start();
    agents[0]!.client.update({ sessionId: "acp-1", update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "x", _meta: { tool: "Bash" } } } as acp.SessionNotification);
    const ev = s.events.filter((e) => e.kind === "update").at(-1)!;
    expect(ev.data).toMatchObject({ sessionUpdate: "tool_call", toolName: "Bash" });
  });

  test("the agent reads and writes files only inside the session's worktree", async () => {
    setup();
    const s = await start();
    const c = agents[0]!.client;
    const file = path.join(s.mounts[0]!.dir, "notes.txt");
    await c.writeTextFile({ sessionId: "acp-1", path: file, content: "a\nb\nc\n" });
    expect((await c.readTextFile({ sessionId: "acp-1", path: file })).content).toBe("a\nb\nc\n");
    expect((await c.readTextFile({ sessionId: "acp-1", path: file, line: 2, limit: 1 })).content).toBe("b");
    expect(kinds(s)).toContain("fs_write");
    await expect(c.readTextFile({ sessionId: "acp-1", path: "/etc/hosts" })).rejects.toThrow();
  });

  test("an option chosen during a turn reaches the agent at once", async () => {
    setup();
    const s = await start();
    await go(s, "one");
    const before = agents[0]!.calls.length;
    await s.setConfigOption("mode", "plan");
    await s.setConfigOption("model", "slow");
    expect(agents[0]!.calls.slice(before)).toEqual(["config:mode", "config:model"]);
    expect(s.summary().pendingConfig).toBeUndefined();
    expect(store.sessions.listSessions().find((r) => r.id === s.id)!.mode).toBe("plan");
    agents[0]!.turns[0]!.end();
  });

  test("an agent that cannot take an option during a turn gets it at its end, before the next queued prompt", async () => {
    setup(() => new FakeAgent({ refusesWhenBusy: true }));
    const s = await start();
    await s.setConfigOption("model", "fast");
    expect(agents[0]!.calls).toContain("config:model");

    await go(s, "one");
    await s.submit("two");
    const before = agents[0]!.calls.length;
    await s.setConfigOption("mode", "plan");
    await s.setConfigOption("model", "slow");
    expect(agents[0]!.calls.length).toBe(before); // nothing is sent during the turn
    expect(s.summary().pendingConfig).toEqual({ mode: "plan", model: "slow" });

    agents[0]!.turns[0]!.end();
    await waitFor("the change", () => !s.summary().pendingConfig && agents[0]!.calls.length >= before + 2);
    expect(agents[0]!.calls.slice(before, before + 2)).toEqual(["config:model", "config:mode"]);
    expect(s.summary().pendingConfig).toBeUndefined();
  });

  test("the options chosen for a session are saved and put back when its agent is resumed, even after a daemon restart", async () => {
    const defaults = [{ id: "mode", currentValue: "default" }, { id: "effort", currentValue: "low" }, { id: "model", currentValue: "small" }];
    setup(() => new FakeAgent({ resume: true, options: defaults }));
    const s = await start();
    await s.setConfigOption("effort", "high");
    await s.setConfigOption("model", "big");
    // the agent changes its own mode (a plan was approved): kept too
    agents[0]!.client.update({ sessionId: "acp-1", update: { sessionUpdate: "current_mode_update", currentModeId: "acceptEdits" } } as acp.SessionNotification);
    await s.suspend();

    const back = Session.restore(store.sessions.listSessions().find((r) => r.id === s.id)!, store, services);
    open.push(back);
    await back.resume();
    expect(agents[1]!.calls.filter((c) => c.startsWith("config:"))).toEqual(["config:model", "config:effort", "config:mode"]);
  });

  describe("an adopted session goes on with the model and mode it last ran with", () => {
    // as Claude's adapter reports a resumed session that ran on Opus 5.6 in auto mode: the alias `opus` runs it
    const options = [
      { id: "model", type: "select", currentValue: "opus", options: [{ value: "default", name: "Default" }, { value: "opus", name: "Opus 5.6" }, { value: "claude-opus-5-5", name: "Opus 5.5" }] },
      { id: "mode", type: "select", currentValue: "auto" },
    ];
    const modes = { currentModeId: "auto", availableModes: [{ id: "default", name: "d" }, { id: "auto", name: "a" }] };
    const adopt = async (unattended: boolean, ranWith: { model?: string; mode?: string } = { model: "claude-opus-5-6", mode: "auto" }, make = () => new FakeAgent({ resume: true, options, modes })) => {
      setup(make);
      const plain = services.agentFor;
      services.agentFor = (id) => ({ ...plain(id)!, history: { list: async () => [], digest: async () => "", prepare: async () => "acp-copy", lastOptions: async () => ranWith } });
      const s = await Session.create([{ id: "r1", name: "app", path: repo, createdAt: 1 }], store, services, { createdBy: "tester", agentId: "fake", adopt: { id: "ext-1", unattended } });
      open.push(s);
      return { s, saved: JSON.parse(store.sessions.listSessions().find((r) => r.id === s.id)!.config ?? "{}") as Record<string, unknown> };
    };

    test("an admin's: the model the agent resumed it on is kept as the session's choice, and its unattended mode too", async () => {
      const { s, saved } = await adopt(true);
      // the agent took both up from its record: the model is not set again, the mode only to tell the page (as for every resume)
      expect(agents[0]!.calls).toEqual(["initialize", "resume:acp-copy", "config:mode"]);
      expect(saved).toEqual({ model: "opus", mode: "auto" });
      expect(s.events.find((e) => e.kind === "adopted")!.data).toMatchObject({ externalId: "ext-1", ranWith: { model: "claude-opus-5-6", mode: "auto" } });
      expect(s.events.filter((e) => e.kind === "mode").at(-1)!.data).toEqual({ mode: "auto" });
      // the mode it last ran in outside Maalem was nobody's grant here, even with a default-mode setting in place
      expect(s.events.some((e) => e.kind === "mode_granted")).toBe(false);
      expect(s.unattended()).toBe(false);
    });
    test("for whoever may not use an unattended mode, it starts in the default one", async () => {
      const { saved } = await adopt(false);
      expect(agents[0]!.calls).toContain("mode:default");
      expect(saved).toEqual({ model: "opus", mode: "default" });
    });
    test("a choice made afterwards (a recipe's, a person's) beats the adopted one, also after a restart", async () => {
      const { s } = await adopt(true);
      await s.setConfigOption("model", "claude-opus-5-5"); // what kickOff does with a recipe's model
      await s.setConfigOption("mode", "default");
      await s.suspend();
      const back = Session.restore(store.sessions.listSessions().find((r) => r.id === s.id)!, store, services);
      open.push(back);
      await back.resume();
      expect(JSON.parse(store.sessions.listSessions().find((r) => r.id === s.id)!.config!)).toEqual({ model: "claude-opus-5-5", mode: "default" });
      // the agent reports the session on `opus` again (from its record): Maalem puts the choice back
      expect(agents[1]!.calls.filter((c) => c.startsWith("config:"))).toEqual(["config:model", "config:mode"]);
      expect(agents[1]!.calls).toContain("mode:default");
    });
    test("a start that failed keeps what the original ran with for the next one, across a restart", async () => {
      let n = 0;
      const { s, saved } = await adopt(true, undefined, () => new FakeAgent({ resume: true, options, modes, initFails: n++ === 0 }));
      expect(s.state).toBe("failed");
      expect(saved).toEqual({});
      const back = Session.restore(store.sessions.listSessions().find((r) => r.id === s.id)!, store, services);
      open.push(back);
      await back.resume();
      expect(agents[1]!.calls).toContain("resume:acp-copy");
      expect(JSON.parse(store.sessions.listSessions().find((r) => r.id === s.id)!.config!)).toEqual({ model: "opus", mode: "auto" });
    });
    test("names too long to be a model or a mode, whatever the extension read, are not taken", async () => {
      const { s, saved } = await adopt(true, { model: "m".repeat(201), mode: "a".repeat(201) });
      expect((s.events.find((e) => e.kind === "adopted")!.data as { ranWith?: unknown }).ranWith).toBeUndefined();
      expect(saved).toEqual({ mode: "default" });
    });
    test("a record that names no model or mode leaves the agent's and Maalem's defaults", async () => {
      const { saved } = await adopt(true, {});
      expect(agents[0]!.calls).toContain("mode:default");
      expect(saved).toEqual({ mode: "default" });
    });
  });

  test("a new session starts in the mode the settings ask for, and keeps it when the setting changes", async () => {
    setup(() => new FakeAgent({ resume: true, modes: { currentModeId: "auto", availableModes: [{ id: "default", name: "d" }, { id: "plan", name: "p" }, { id: "auto", name: "a" }] } }));
    let asked = "plan";
    services.defaultMode = () => asked;
    const s = await start();
    expect(agents[0]!.calls).toContain("mode:plan");
    asked = "auto";
    await s.suspend();
    await s.resume();
    expect(store.sessions.listSessions().find((r) => r.id === s.id)!.config).toContain("plan");
  });

  test("the session list carries the question the session waits on, until it is answered", async () => {
    setup();
    const s = await start();
    await go(s, "clean up");
    const answer = agents[0]!.client.permission({ sessionId: "acp-1", toolCall: { toolCallId: "t1", title: "rm old.log" }, options: [{ optionId: "ok", kind: "allow_once", name: "Allow" }] } as acp.RequestPermissionRequest);
    await waitFor("the question", () => s.state === "waiting-approval");
    const ask = s.summary().ask!;
    expect(ask).toMatchObject({ title: "rm old.log", options: [{ optionId: "ok", kind: "allow_once", name: "Allow" }] });
    s.resolvePermission(ask.id, "ok");
    await answer;
    expect(s.summary().ask).toBeUndefined();
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
  });

  test("an approval is answered with an offered choice only, and says which mode that choice would set", async () => {
    setup();
    const s = await start();
    await go(s, "plan");
    const answer = agents[0]!.client.permission({ sessionId: "acp-1", toolCall: { toolCallId: "t1", title: "Leave plan mode" }, options: [{ optionId: "ok", kind: "allow_once", name: "Allow" }] } as acp.RequestPermissionRequest);
    await waitFor("the question", () => s.state === "waiting-approval");
    const ask = s.summary().ask!;
    expect(() => s.permissionModeOf(ask.id, "made-up")).toThrow("did not offer");
    expect(s.permissionModeOf(ask.id, "ok")).toBeUndefined(); // the scripted provider maps no option to a mode
    s.resolvePermission(ask.id, "ok");
    await answer;
    agents[0]!.turns[0]!.end();
    await waitFor("idle", () => s.state === "idle");
  });

  test("an agent that is not available fails the start with a clear message", async () => {
    setup();
    services.agentFor = () => undefined;
    const s = await start();
    expect(s.state).toBe("failed");
    expect(s.events.find((e) => e.kind === "error")!.data).toMatchObject({ message: expect.stringContaining("not available") });
  });
});

describe("unattended: a mode that stops asking, granted by a person, for an admin's session", () => {
  const modes = { currentModeId: "default", availableModes: [{ id: "default", name: "d" }, { id: "acceptEdits", name: "e" }, { id: "auto", name: "a" }, { id: "bypassPermissions", name: "b" }] };
  const optionMode = (id: string) => (id === "exit-bypass" ? "bypassPermissions" : id === "exit-edits" ? "acceptEdits" : undefined);
  const user = (id: string, role: "admin" | "member") => {
    if (store.users.getUser(id)) store.users.updateUser(id, { role });
    else store.users.insertUser({ id, name: id, role, token: `token-${id}` });
  };
  async function startAs(owner: string, o: { parentId?: string; spawnKey?: string } = {}, defaults?: { mode: string; by?: string }): Promise<Session> {
    setup(() => new FakeAgent({ modes, resume: true }));
    if (defaults) Object.assign(services, { defaultMode: () => defaults.mode, defaultModeBy: () => defaults.by });
    const agentFor = services.agentFor;
    services.agentFor = (id) => ({ ...agentFor(id)!, permissionOptionMode: optionMode });
    const s = await Session.create([{ id: "r1", name: "app", path: repo, createdAt: 1 }], store, services, { createdBy: owner, agentId: "fake", ...o });
    open.push(s);
    return s;
  }
  const agentMode = (_s: Session, mode: string) => agents[0]!.client.update({ sessionId: "acp-1", update: { sessionUpdate: "current_mode_update", currentModeId: mode } } as acp.SessionNotification);

  test("a person's choice grants it; the agent may lower the mode it runs in, never raise what was granted", async () => {
    user("boss", "admin");
    const s = await startAs("boss");
    expect(s.unattended()).toBe(false); // the default mode
    await s.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" });
    expect(s.events.filter((e) => e.kind === "mode_granted").map((e) => e.data)).toEqual([{ mode: "bypassPermissions", by: "boss", via: "config", ownerAdmin: true }]);
    expect(s.unattended()).toBe(true);
    agentMode(s, "default"); // the agent lowers it
    await waitFor("the mode", () => s.permissionMode === "default");
    expect(s.unattended()).toBe(false);
    agentMode(s, "bypassPermissions"); // and back up, within what was granted
    await waitFor("the mode", () => s.permissionMode === "bypassPermissions");
    expect(s.unattended()).toBe(true);
    await s.setConfigOption("mode", "default", { by: "boss", via: "config" }); // a person lowers the grant
    agentMode(s, "bypassPermissions"); // the agent cannot raise it again
    await waitFor("the mode", () => s.permissionMode === "bypassPermissions");
    expect(s.unattended()).toBe(false);
  });

  test("an agent that switches itself to such a mode was granted nothing; nor is a choice made without a person", async () => {
    user("boss", "admin");
    const s = await startAs("boss");
    agentMode(s, "bypassPermissions");
    await waitFor("the mode", () => s.permissionMode === "bypassPermissions");
    expect(s.unattended()).toBe(false);
    await s.setConfigOption("mode", "bypassPermissions"); // no grant given (a restore, a recipe applied without a person)
    expect(s.unattended()).toBe(false);
    expect(s.events.some((e) => e.kind === "mode_granted")).toBe(false);
  });

  test("the owner's role is read at each call: a demoted or revoked owner, or a member's session, is never unattended", async () => {
    user("boss", "admin");
    user("mia", "member");
    const s = await startAs("boss");
    await s.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" });
    expect(s.unattended()).toBe(true);
    store.users.updateUser("boss", { role: "member" });
    expect(s.unattended()).toBe(false);
    store.users.updateUser("boss", { role: "admin" });
    expect(s.unattended()).toBe(true);
    const m = await startAs("mia");
    await m.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" }); // an admin chose it for a member's session
    expect(m.unattended()).toBe(false);
    const nobody = await startAs("ghost"); // an account that does not exist
    await nobody.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" });
    expect(nobody.unattended()).toBe(false);
  });

  test("a person's answer that switches the mode is a grant; one that does not, or a rule's, is not", async () => {
    user("boss", "admin");
    const s = await startAs("boss");
    await go(s, "plan it");
    const ask = (id: string) => void agents[0]!.client.permission({ sessionId: "acp-1", toolCall: { toolCallId: id, title: "Leave plan mode" }, options: [{ optionId: "exit-bypass", kind: "allow_always", name: "Bypass" }, { optionId: "exit-edits", kind: "allow_once", name: "Edits" }, { optionId: "plain", kind: "allow_once", name: "Yes" }] } as acp.RequestPermissionRequest);
    ask("t1");
    await waitFor("the question", () => s.state === "waiting-approval");
    s.resolvePermission(s.waitingAsk!.id, "plain", "boss");
    expect(s.events.some((e) => e.kind === "mode_granted")).toBe(false);
    ask("t2");
    await waitFor("the question", () => s.state === "waiting-approval");
    s.resolvePermission(s.waitingAsk!.id, "exit-bypass", "boss");
    expect(s.events.filter((e) => e.kind === "mode_granted").at(-1)!.data).toEqual({ mode: "bypassPermissions", by: "boss", via: "permission", ownerAdmin: true });
    agentMode(s, "bypassPermissions"); // the agent reports the switch the answer made
    await waitFor("the mode", () => s.permissionMode === "bypassPermissions");
    expect(s.unattended()).toBe(true);
  });

  test("auto granted does not cover bypassPermissions: the agent cannot raise one into the other, live or after a restart", async () => {
    user("boss", "admin");
    const s = await startAs("boss");
    await s.setConfigOption("mode", "auto", { by: "boss", via: "config" });
    expect(s.unattended()).toBe(true);
    agentMode(s, "bypassPermissions");
    await waitFor("the mode", () => s.permissionMode === "bypassPermissions");
    expect(s.unattended()).toBe(false);
    await s.suspend();
    open.splice(open.indexOf(s), 1);
    const back = Session.restore(store.sessions.listSessions().find((r) => r.id === s.id)!, store, services);
    expect(back.permissionMode).toBe("bypassPermissions");
    expect(back.unattended()).toBe(false);
    const down = await startAs("boss");
    await down.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" });
    agentMode(down, "auto"); // lower is within the grant
    await waitFor("the mode", () => down.permissionMode === "auto");
    expect(down.unattended()).toBe(true);
  });

  test("a grant made while the owner was not an admin stays void after they become one", async () => {
    user("mia", "member");
    const s = await startAs("mia");
    await s.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" });
    expect(s.events.find((e) => e.kind === "mode_granted")!.data).toMatchObject({ ownerAdmin: false });
    store.users.updateUser("mia", { role: "admin" });
    try {
      expect(s.unattended()).toBe(false);
      await s.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" }); // granted again, now that she is one
      expect(s.unattended()).toBe(true);
    } finally {
      store.users.updateUser("mia", { role: "member" });
    }
  });

  test("the admins' default-mode setting is a grant in the name of its layer, once; the owner must still be an admin", async () => {
    user("boss", "admin");
    user("mia", "member");
    const s = await startAs("boss", {}, { mode: "bypassPermissions", by: "setting:workspace" });
    expect(s.events.filter((e) => e.kind === "mode_granted").map((e) => e.data)).toEqual([{ mode: "bypassPermissions", by: "setting:workspace", via: "default", ownerAdmin: true }]);
    expect(s.unattended()).toBe(true);
    await s.suspend();
    await s.resume(); // the mode is now the session's own choice: no second grant
    expect(s.events.filter((e) => e.kind === "mode_granted")).toHaveLength(1);
    expect(s.unattended()).toBe(true);
    const m = await startAs("mia", {}, { mode: "bypassPermissions", by: "setting:application" });
    expect(m.events.filter((e) => e.kind === "mode_granted")).toHaveLength(1);
    expect(m.unattended()).toBe(false);
    // a default nobody can be named for (the MAALEM_MODE way, or an unknown layer) grants nothing
    const anon = await startAs("boss", {}, { mode: "bypassPermissions" });
    expect(anon.permissionMode).toBe("bypassPermissions");
    expect(anon.unattended()).toBe(false);
  });

  test("the grant is in the log: a restored session keeps it; a sub-session names its parent on the row and in the log", async () => {
    user("boss", "admin");
    const s = await startAs("boss");
    await s.setConfigOption("mode", "bypassPermissions", { by: "boss", via: "config" });
    const child = await startAs("boss", { parentId: s.id, spawnKey: "k1" });
    expect(child.parentId).toBe(s.id);
    expect(child.summary().parentId).toBe(s.id);
    expect(child.events.find((e) => e.kind === "spawned")!.data).toEqual({ parent: s.id, by: `agent:${s.id}`, onBehalfOf: "boss", key: "k1" });
    for (const x of [s, child]) {
      await x.suspend();
      open.splice(open.indexOf(x), 1); // the copies restored below own their logs from now on
    }
    const rows = store.sessions.listSessions();
    expect(rows.find((r) => r.id === child.id)!.parent_id).toBe(s.id);
    const back = Session.restore(rows.find((r) => r.id === s.id)!, store, services);
    expect(back.unattended()).toBe(true);
    expect(Session.restore(rows.find((r) => r.id === child.id)!, store, services).parentId).toBe(s.id);
  });
});

describe("a prompt another session's agent sends", () => {
  test("is recorded in the agent's name, for the person, with its hop, whether sent at once or after the queue", async () => {
    setup();
    const s = await start();
    const via = { onBehalfOf: "tester", hop: 2 };
    void s.submit("first", "agent:p1", [], via).catch(() => {}); // resolves when the turn ends
    await waitFor("the turn", () => s.state === "working" && agents[0]!.turns.length === 1);
    await s.submit("second", "agent:p1", [], { ...via, hop: 3 }); // busy: queued
    expect(s.events.findLast((e) => e.kind === "prompt_queued")!.data).toMatchObject({ text: "second", by: "agent:p1", onBehalfOf: "tester", hop: 3 });
    agents[0]!.turns[0]!.end();
    await waitFor("the end of the turn", () => s.state === "idle");
    expect(s.drainQueue()).toBe(true); // what the app does when the session is idle
    await waitFor("the queued prompt", () => s.events.filter((e) => e.kind === "user_prompt").length === 2);
    const sent = s.events.filter((e) => e.kind === "user_prompt").map((e) => e.data);
    expect(sent).toEqual([{ text: "first", by: "agent:p1", onBehalfOf: "tester", hop: 2 }, { text: "second", by: "agent:p1", onBehalfOf: "tester", hop: 3 }]);
  });
});
