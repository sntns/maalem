import { describe, expect, it } from "vitest";
import { activatePaneTab, closeOtherPaneTabs, closePane, closePaneTab, defaultPane, filesTab, openInPane, paneView, restorePane, REVIEW, setMaximized, type PaneState } from "./editorlayout";

const file = (path: string) => ({ kind: "file", scope: "repo", owner: "r1", path }) as const;
const TRANSCRIPT_ID = "panel:transcript";

describe("session pane", () => {
  it("keeps the row on Files when a file goes away: another file, else the tree", () => {
    const p = defaultPane();
    openInPane(p, { kind: "panel", panel: "review" });
    openInPane(p, { kind: "panel", panel: "files" });
    const a = openInPane(p, { kind: "file", scope: "session", owner: "s1", path: "a.ts" });
    openInPane(p, { kind: "panel", panel: "checks" });
    activatePaneTab(p, a.id);
    expect(paneView(p, "s2").active).toBe("panel:files"); // that file is another session's
    closePaneTab(p, a.id, "s1");
    expect(p.active).toBe("panel:files");
  });
  const review = { kind: "panel", panel: "review" } as const;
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

  it("the Files tab goes back to the file left last, only while it is open and for its own session", () => {
    const p = defaultPane();
    openInPane(p, sfile("s1", "a.ts"));
    openInPane(p, review);
    const id = "file:session:s1:a.ts";
    expect(ids(p)).toContain(id);
    expect(filesTab(p, "s1", id)).toBe(id);
    expect(filesTab(p, "s2", id)).toBeNull();
    expect(filesTab(p, "s1", null)).toBeNull();
    closePaneTab(p, id, "s1");
    expect(filesTab(p, "s1", id)).toBeNull();
  });

  it("the checks and the pull request are views of the pane, kept when the page is loaded again", () => {
    const p = defaultPane();
    for (const panel of ["checks", "delivery"] as const) openInPane(p, { kind: "panel", panel });
    expect(ids(restorePane(JSON.parse(JSON.stringify(p))))).toEqual(["panel:checks", "panel:delivery"]);
  });

  it("a session that delivers nothing (a reviewer's) never shows the pull request left open by another", () => {
    const p = defaultPane();
    openInPane(p, { kind: "panel", panel: "delivery" });
    expect(paneView(p, "s1", { delivers: false }).open).toBe(false);
    openInPane(p, review);
    openInPane(p, { kind: "panel", panel: "delivery" });
    expect(paneView(p, "s1", { delivers: false })).toMatchObject({ open: true, active: REVIEW });
    expect(paneView(p, "s2").active).toBe("panel:delivery");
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

  // layouts as they were stored before the pane: groups of tabs in splits
  const panel = (p: string) => ({ id: `panel:${p}`, kind: "panel", panel: p });
  const repoTab = (path: string) => ({ id: `file:repo:r1:${path}`, kind: "file", scope: "repo", owner: "r1", path });
  const group = (id: string, tabs: object[], active: string | null) => ({ type: "group", id, tabs, active });

  it("migrates a split layout: the pane opens on what was beside the transcript, even unfocused", () => {
    // what the agent's preview tool did: the Aperçu in a new group at the right, focus left on the conversation
    const raw = { root: { type: "split", id: "s", dir: "row", children: [group("g1", [panel("transcript"), panel("review")], TRANSCRIPT_ID), group("g2", [panel("preview"), repoTab("a.ts")], "panel:preview")] }, focused: "g1" };
    const p = restorePane(raw);
    expect(ids(p)).toEqual([REVIEW, "panel:preview", "file:repo:r1:a.ts"]);
    expect(p).toMatchObject({ active: "panel:preview", open: true, maximized: false });
  });

  it("migrates one group: open on what was shown instead of the transcript, closed otherwise", () => {
    const tabs = [panel("transcript"), panel("review"), panel("preview"), repoTab("a.ts")];
    expect(restorePane({ root: group("g", tabs, "file:repo:r1:a.ts"), focused: "g" })).toMatchObject({ active: "file:repo:r1:a.ts", open: true });
    expect(restorePane({ root: group("g", tabs, TRANSCRIPT_ID), focused: "g" })).toMatchObject({ active: REVIEW, open: false });
  });

  it("keeps other sessions' files when closing the others", () => {
    const p = defaultPane();
    openInPane(p, review);
    openInPane(p, sfile("s1", "a.ts"));
    openInPane(p, file("b.ts"));
    closeOtherPaneTabs(p, "file:repo:r1:b.ts", "s2");
    expect(ids(p)).toEqual(["file:session:s1:a.ts", "file:repo:r1:b.ts"]);
    expect(p.active).toBe("file:repo:r1:b.ts");
  });

  it("bringing a tab to the front shows the pane", () => {
    const p = defaultPane();
    openInPane(p, review);
    openInPane(p, file("a.ts"));
    closePane(p);
    activatePaneTab(p, REVIEW);
    expect(p).toMatchObject({ open: true, active: REVIEW });
    activatePaneTab(p, "nope");
    expect(p.active).toBe(REVIEW);
  });

  it("migrates what is readable when some stored tabs are not", () => {
    const raw = { root: { type: "group", id: "g", tabs: [null, 7, { kind: "panel", panel: "transcript", id: "forged" }, { kind: "panel", panel: "review" }, { kind: "file", scope: "x", owner: "r", path: "p" }], active: "panel:review" }, focused: "g" };
    expect(restorePane(raw)).toEqual({ tabs: [{ id: REVIEW, kind: "panel", panel: "review" }], active: REVIEW, open: true, maximized: false });
  });

  it("gives an empty pane for shapes it does not know", () => {
    for (const raw of [null, 3, "x", {}, { root: { type: "split" } }, { tabs: "no" }]) expect(restorePane(raw)).toEqual(defaultPane());
  });

  it("Files is a tab like the Review: opened, kept while the pane is closed, and restored", () => {
    const p = defaultPane();
    openInPane(p, { kind: "panel", panel: "files" });
    closePane(p);
    expect(restorePane(JSON.parse(JSON.stringify(p)))).toMatchObject({ active: "panel:files", open: false });
  });
});
