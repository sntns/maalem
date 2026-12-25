import { describe, expect, it } from "vitest";
import { activate, activatePaneTab, closeGroup, closeOthers, closePane, closePaneTab, closeTab, defaultPane, defaultState, findGroup, groupOfTab, groups, moveTab, openInPane, openTab, paneView, restore, restorePane, REVIEW, setMaximized, splitTab, toggleReview, TRANSCRIPT, type Node, type PaneState, type Split } from "./editorlayout";

const file = (path: string) => ({ kind: "file", scope: "repo", owner: "r1", path }) as const;
const shape = (n: Node): string => (n.type === "group" ? `[${n.tabs.map((t) => t.id.replace(/^panel:|^file:repo:r1:/, "")).join(",")}]` : `${n.dir === "row" ? "H" : "V"}(${n.children.map(shape).join(" ")})`);

const fresh = () => {
  const s = defaultState();
  openTab(s, file("code"));
  return s;
};

describe("editor layout", () => {
  it("starts with one group holding the three panels", () => {
    const s = defaultState();
    expect(shape(s.root)).toBe("[transcript,review,preview]");
    expect(findGroup(s, s.focused)?.active).toBe("panel:transcript");
  });

  it("opens a file once and focuses it afterwards", () => {
    const s = defaultState();
    openTab(s, file("a.ts"));
    openTab(s, file("b.ts"));
    openTab(s, file("a.ts"));
    const g = groups(s.root)[0]!;
    expect(g.tabs.filter((t) => t.kind === "file")).toHaveLength(2);
    expect(g.active).toBe("file:repo:r1:a.ts");
  });

  it("closing a tab activates a neighbour", () => {
    const s = defaultState();
    openTab(s, file("a.ts"));
    closeTab(s, "file:repo:r1:a.ts");
    expect(groups(s.root)[0]!.tabs).toHaveLength(3);
    expect(groups(s.root)[0]!.active).toBe("panel:preview");
  });

  it("splits to the right then below, and merges back when a group empties", () => {
    const s = fresh();
    const right = splitTab(s, s.focused, "right", "panel:review")!;
    expect(shape(s.root)).toBe("H([transcript,preview,code] [review])");
    splitTab(s, right, "bottom", "panel:review"); // alone in its group: no-op
    expect(shape(s.root)).toBe("H([transcript,preview,code] [review])");
    moveTab(s, "file:repo:r1:code", right);
    const below = splitTab(s, right, "bottom", "file:repo:r1:code")!;
    expect(shape(s.root)).toBe("H([transcript,preview] V([review] [code]))");
    closeTab(s, "file:repo:r1:code");
    expect(groups(s.root)).toHaveLength(2);
    expect(findGroup(s, below)).toBeUndefined();
    expect(shape(s.root)).toBe("H([transcript,preview] [review])");
  });

  it("flattens splits of the same direction", () => {
    const s = fresh();
    splitTab(s, s.focused, "right", "panel:review");
    splitTab(s, groupOfTab(s, "panel:transcript")!.id, "right", "file:repo:r1:code");
    expect((s.root as Split).children).toHaveLength(3);
    expect(shape(s.root)).toBe("H([transcript,preview] [code] [review])");
  });

  it("moving the last tab of a group removes the group", () => {
    const s = defaultState();
    const g2 = splitTab(s, s.focused, "left", "panel:preview")!;
    const first = groupOfTab(s, "panel:transcript")!.id;
    moveTab(s, "panel:preview", first);
    expect(findGroup(s, g2)).toBeUndefined();
    expect(shape(s.root)).toBe("[transcript,review,preview]");
    expect(s.focused).toBe(first);
  });

  it("never closes the transcript: it is where one talks to the agent", () => {
    const s = defaultState();
    for (const t of [...groups(s.root)[0]!.tabs]) closeTab(s, t.id);
    expect(shape(s.root)).toBe("[transcript]");
    openTab(s, file("x"));
    closeOthers(s, "file:repo:r1:x");
    expect(shape(s.root)).toBe("[transcript,x]");
    expect(groups(s.root)[0]!.active).toBe("file:repo:r1:x");
  });

  it("closing the group of the transcript moves it to another one", () => {
    const s = fresh();
    const g2 = splitTab(s, s.focused, "right", "panel:transcript")!;
    moveTab(s, "file:repo:r1:code", g2);
    closeGroup(s, g2);
    expect(shape(s.root)).toBe("[transcript,review,preview]");
  });

  it("closing any other group closes its tabs", () => {
    const s = fresh();
    closeGroup(s, splitTab(s, s.focused, "right", "panel:review")!);
    expect(shape(s.root)).toBe("[transcript,preview,code]");
  });

  it("gives the transcript back to a layout saved without it", () => {
    const s = defaultState();
    const g = groups(s.root)[0]!;
    g.tabs = [];
    g.active = null;
    const r = restore(JSON.parse(JSON.stringify(s)));
    expect(shape(r.root)).toBe("[transcript]");
    expect(groups(r.root)[0]!.active).toBe("panel:transcript");
  });

  it("activate focuses the group", () => {
    const s = fresh();
    const g2 = splitTab(s, s.focused, "right", "panel:review")!;
    activate(s, groupOfTab(s, "file:repo:r1:code")!.id, "file:repo:r1:code");
    expect(s.focused).not.toBe(g2);
  });

  it("restores a saved layout and rejects garbage", () => {
    const s = defaultState();
    splitTab(s, s.focused, "right", "panel:review");
    expect(shape(restore(JSON.parse(JSON.stringify(s))).root)).toBe(shape(s.root));
    expect(shape(restore({ root: { type: "split", children: [] } }).root)).toBe("[transcript,review,preview]");
    expect(shape(restore(null).root)).toBe("[transcript,review,preview]");
  });
});

describe("saved layouts from before the Code view was removed", () => {
  it("drops that tab and fixes the active one", () => {
    const s = defaultState();
    const g = groups(s.root)[0]!;
    g.tabs.splice(2, 0, { id: "panel:code", kind: "panel", panel: "code" } as never);
    g.active = "panel:code";
    const r = restore(JSON.parse(JSON.stringify(s)));
    expect(shape(r.root)).toBe("[transcript,review,preview]");
    expect(groups(r.root)[0]!.active).toBe("panel:transcript");
  });
});

describe("session pane", () => {
  const review = { kind: "panel", panel: "review" } as const;
  const preview = { kind: "panel", panel: "preview" } as const;
  const sfile = (owner: string, path: string) => ({ kind: "file", scope: "session", owner, path }) as const;
  const ids = (p: PaneState) => p.tabs.map((t) => t.id);

  it("starts closed and empty", () => {
    expect(defaultPane()).toEqual({ tabs: [], active: null, open: false, maximized: false });
  });

  it("opening a tab shows the pane on it, once", () => {
    const p = defaultPane();
    openInPane(p, file("a.ts"));
    openInPane(p, review);
    openInPane(p, file("a.ts"));
    expect(ids(p)).toEqual(["file:repo:r1:a.ts", REVIEW]);
    expect(p).toMatchObject({ active: "file:repo:r1:a.ts", open: true });
  });

  it("Review toggles the pane, or comes to the front", () => {
    const p = defaultPane();
    toggleReview(p);
    expect(p).toMatchObject({ open: true, active: REVIEW });
    openInPane(p, file("a.ts"));
    toggleReview(p);
    expect(p).toMatchObject({ open: true, active: REVIEW });
    toggleReview(p);
    expect(p.open).toBe(false);
    expect(ids(p)).toEqual([REVIEW, "file:repo:r1:a.ts"]); // kept for next time
  });

  it("closing a tab activates a neighbour; the last one closes the pane", () => {
    const p = defaultPane();
    openInPane(p, review);
    openInPane(p, file("a.ts"));
    setMaximized(p, true);
    closePaneTab(p, "file:repo:r1:a.ts", null);
    expect(p).toMatchObject({ active: REVIEW, open: true, maximized: true });
    closePaneTab(p, REVIEW, null);
    expect(p).toEqual({ tabs: [], active: null, open: false, maximized: false });
  });

  it("only an open pane takes the whole width, and closing it ends that", () => {
    const p = defaultPane();
    setMaximized(p, true);
    expect(p.maximized).toBe(false);
    openInPane(p, review);
    setMaximized(p, true);
    expect(p.maximized).toBe(true);
    closePane(p);
    expect(p).toMatchObject({ open: false, maximized: false });
  });

  it("shows another session's files only under that session", () => {
    const p = defaultPane();
    openInPane(p, review);
    openInPane(p, file("repo.ts"));
    openInPane(p, sfile("s1", "mine.ts"));
    expect(paneView(p, "s1")).toEqual({ tabs: p.tabs, active: "file:session:s1:mine.ts", open: true, maximized: false });
    const other = paneView(p, "s2");
    expect(other.tabs.map((t) => t.id)).toEqual([REVIEW, "file:repo:r1:repo.ts"]);
    expect(other.active).toBe(REVIEW);
  });

  it("is never open nor maximized with nothing this session can see", () => {
    const p = defaultPane();
    openInPane(p, sfile("s1", "a.ts"));
    setMaximized(p, true);
    expect(paneView(p, "s2")).toEqual({ tabs: [], active: null, open: false, maximized: false });
    expect(paneView(p, "s1")).toMatchObject({ open: true, maximized: true });
  });

  it("closing picks a visible neighbour, and the last visible tab closes the pane", () => {
    const p = defaultPane();
    openInPane(p, review);
    openInPane(p, sfile("s1", "a.ts"));
    openInPane(p, file("b.ts"));
    openInPane(p, file("c.ts"));
    activatePaneTab(p, "file:repo:r1:b.ts");
    closePaneTab(p, "file:repo:r1:b.ts", "s2");
    expect(p.active).toBe("file:repo:r1:c.ts");
    closePaneTab(p, "file:repo:r1:c.ts", "s2");
    expect(p.active).toBe(REVIEW); // not the other session's file
    closePaneTab(p, REVIEW, "s2");
    expect(p).toMatchObject({ open: false, maximized: false });
    expect(ids(p)).toEqual(["file:session:s1:a.ts"]); // still there for its own session
  });

  it("restores a stored pane, dropping what no longer means anything, never maximized", () => {
    const stored = { tabs: [{ kind: "panel", panel: "review" }, { kind: "panel", panel: "transcript" }, { kind: "panel", panel: "code" }, { kind: "file", scope: "repo", owner: "r1", path: "a.ts", id: "forged" }, { kind: "file", scope: "repo", owner: "r1", path: "a.ts" }, null], active: "file:repo:r1:a.ts", open: true, maximized: true };
    const p = restorePane(JSON.parse(JSON.stringify(stored)));
    expect(p).toEqual({ tabs: [{ id: REVIEW, kind: "panel", panel: "review" }, { id: "file:repo:r1:a.ts", kind: "file", scope: "repo", owner: "r1", path: "a.ts" }], active: "file:repo:r1:a.ts", open: true, maximized: false });
    expect(restorePane({ tabs: [], active: "x", open: true })).toEqual(defaultPane());
  });

  it("migrates a split layout: the pane opens on what was beside the transcript, even unfocused", () => {
    const s = defaultState();
    splitTab(s, s.focused, "right", "panel:preview"); // what the agent's preview tool did
    openTab(s, file("a.ts"), groups(s.root)[1]!.id);
    activate(s, groups(s.root)[1]!.id, "panel:preview");
    activate(s, groups(s.root)[0]!.id, TRANSCRIPT); // focus back on the conversation
    const p = restorePane(JSON.parse(JSON.stringify(s)));
    expect(ids(p)).toEqual([REVIEW, "panel:preview", "file:repo:r1:a.ts"]);
    expect(p).toMatchObject({ active: "panel:preview", open: true, maximized: false });
  });

  it("migrates one group: open on what was shown instead of the transcript, closed otherwise", () => {
    const s = defaultState();
    openTab(s, file("a.ts"));
    expect(restorePane(JSON.parse(JSON.stringify(s)))).toMatchObject({ active: "file:repo:r1:a.ts", open: true });
    activate(s, s.focused, TRANSCRIPT);
    expect(restorePane(JSON.parse(JSON.stringify(s)))).toMatchObject({ active: REVIEW, open: false });
  });

  it("migrates what is readable when some stored tabs are not", () => {
    const raw = { root: { type: "group", id: "g", tabs: [null, 7, { kind: "panel", panel: "transcript", id: "forged" }, { kind: "panel", panel: "review" }, { kind: "file", scope: "x", owner: "r", path: "p" }], active: "panel:review" }, focused: "g" };
    expect(restorePane(raw)).toEqual({ tabs: [{ id: REVIEW, kind: "panel", panel: "review" }], active: REVIEW, open: true, maximized: false });
  });

  it("gives an empty pane for shapes it does not know", () => {
    for (const raw of [null, 3, "x", {}, { root: { type: "split" } }, { tabs: "no" }]) expect(restorePane(raw)).toEqual(defaultPane());
  });
});
