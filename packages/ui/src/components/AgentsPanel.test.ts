import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";
import type { SessionSummary } from "@maalem/protocol";
import AgentsPanel from "./AgentsPanel.vue";
import AttentionList from "./AttentionList.vue";
import { render } from "./render";

vi.hoisted(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} }));
const store = reactive<Record<string, unknown>>({});
vi.mock("@/stores/maalem", () => ({ useMaalem: () => store }));
vi.mock("@/stores/editor", () => ({ useEditor: () => ({}) }));
const session = (id: string, o: Partial<SessionSummary> = {}) => ({ id, title: `Session ${id}`, state: "idle", cwd: "/w", mounts: [], pendingApprovals: 0, createdAt: 1, ...o }) as unknown as SessionSummary;
const sent: unknown[] = [];
beforeEach(() => {
  sent.length = 0;
  for (const k of Object.keys(store)) delete store[k];
  Object.assign(store, {
    connected: true, isAdmin: true, attention: [], elsewhere: [], pendingHandoffs: [], events: {}, wsTasks: [], wsRepos: [],
    wsSessions: [session("a"), session("b", { parentId: "a", state: "working" })],
    outside: { b: [{ dir: "/w/side", name: "side", mount: "app", files: 3 }] },
    diffs: { a: [{ path: "x", diff: "--- a/x\n+++ b/x\n@@ -1 +1,2 @@\n-old\n+new\n+more\n" }] },
    unreadTurnsOf: (s: SessionSummary) => (s.id === "a" ? 2 : 0), spanOf: () => ({ end: 1 }), checkStateOf: (s: SessionSummary) => (s.id === "a" ? { is: "failed", count: 1 } : { is: "none" }),
    send: (m: unknown) => sent.push(m),
  });
});
const text = (html: string) => html.replaceAll("&#39;", "'").replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, "\n").split("\n").map((x) => x.trim()).filter(Boolean);

describe("the Overview's agents", () => {
  it("gives each session one line: what it does, its changes, the turns to review, the checks; a sub-session under its parent", async () => {
    const words = text(await render(AgentsPanel));
    expect(words).toEqual(expect.arrayContaining(["Session a", "+2", "−1", "2 tours", "1 échec", "Session b", "ouverte par « Session a »"]));
    expect(words.indexOf("Session a")).toBeLessThan(words.indexOf("Session b"));
    expect(words).toContain("Rien n'attend votre décision.");
  });
  it("says what an agent wrote outside its session's folder", async () => {
    const words = text(await render(AgentsPanel));
    expect(words.filter((w) => w === "3 fichiers ailleurs")).toHaveLength(1);
    expect(words.indexOf("3 fichiers ailleurs")).toBeGreaterThan(words.indexOf("Session b"));
  });
  it("asks once for the changes the daemon has not sent", async () => {
    await render(AgentsPanel);
    expect(sent).toEqual([{ t: "diff", session: "b" }]);
  });
  it("puts what waits on the person first, answerable in place", async () => {
    store.attention = [{ sessionId: "b", title: "Session b", kind: "approval", count: 1, at: 1, ask: { requestId: "r", title: "git push", options: [{ optionId: "y", name: "Allow", kind: "allow_once" }, { optionId: "n", name: "Reject", kind: "reject_once" }] } }, { sessionId: "a", title: "Session a", kind: "done", count: 1, at: 1 }];
    const words = text(await render(AgentsPanel));
    const first = words.slice(0, words.indexOf("Les agents et leur résultat"));
    expect(first).toEqual(expect.arrayContaining(["Session b", "git push", "Refuser", "Autoriser"]));
    expect(first).not.toContain("Session a"); // a finished turn is to review, not to decide
  });
  it("says what a held message is: to whom, and its text", async () => {
    store.attention = [{ sessionId: "a", title: "Session a", kind: "handoff", count: 1, since: 1 }];
    store.pendingHandoffs = [{ id: "h", kind: "message", from: "a", to: "b", text: "\nThe discount comes first.\nThen the rest.", summary: "", status: "pending", createdAt: 1 }];
    store.sessionLabel = (id: string) => `Session ${id}`;
    expect(text(await render(AgentsPanel))).toEqual(expect.arrayContaining(["veut écrire à « Session b »", "« The discount comes first. »"]));
  });
  it("leaves empty what there is nothing to say about", async () => {
    store.wsSessions = [session("c")];
    store.diffs = { c: [] };
    const words = text(await render(AgentsPanel));
    expect(words.slice(words.indexOf("Session c"))).toEqual(["Session c", expect.stringMatching(/^A fini/)]);
  });
});

describe("what waits, at the foot of the column", () => {
  const here = { sessionId: "a", title: "Session a", kind: "handoff", count: 1, at: 1 }, there = { ...here, sessionId: "z", title: "Session z", place: "nemo", daemon: "", workspaceId: "n" };
  it("only tells what waits elsewhere: the Overview and the sessions above tell the rest", async () => {
    store.attention = [here];
    store.elsewhere = [there];
    const html = await render(AttentionList);
    expect(html).not.toContain("Session a");
    expect(html).toContain("Session z");
  });
});
