import type { SessionSummary } from "@maalem/protocol";
import { describe, expect, test } from "vitest";
import { paletteKey, previousSession, rankFiles } from "./palette";

const sess = (o: Partial<SessionSummary> & { id: string }): SessionSummary => ({ title: o.id, state: "idle", agent: "a", mounts: [], cwd: "", createdAt: 1, pendingApprovals: 0, queued: 0, inboxPending: 0, lastSeq: 0, resumable: false, ...o });

describe("rankFiles", () => {
  const files = ["src/lib/connection.ts", "src/lib/connection.test.ts", "docs/connection-notes.md", "src/stores/maalem.ts", "src/components/Connect.vue"];
  test("names that start with the query first, then names that hold it, then paths", () => {
    expect(rankFiles(files, "conn")).toEqual(["src/components/Connect.vue", "src/lib/connection.ts", "src/lib/connection.test.ts", "docs/connection-notes.md"]);
    expect(rankFiles(files, "tion.t")).toEqual(["src/lib/connection.ts", "src/lib/connection.test.ts"]);
    expect(rankFiles(files, "lib/")).toEqual(["src/lib/connection.ts", "src/lib/connection.test.ts"]);
    expect(rankFiles(["a/note.md", "b/mynote.md", "note/x.md"], "note")).toEqual(["a/note.md", "b/mynote.md", "note/x.md"]);
  });
  test("a shorter name wins among equals, case and accents do not matter", () => {
    expect(rankFiles(["a/Écran.vue", "b/ecran-long.vue"], "ECRAN")).toEqual(["a/Écran.vue", "b/ecran-long.vue"]);
  });
  test("no query lists the first files; the list is capped", () => {
    expect(rankFiles(files, "", 2)).toEqual(files.slice(0, 2));
    expect(rankFiles(files, "conn", 2)).toEqual(["src/components/Connect.vue", "src/lib/connection.ts"]);
    expect(rankFiles(files, "   ", 2)).toEqual(files.slice(0, 2));
  });
});

describe("previousSession", () => {
  const sessions = [sess({ id: "a" }), sess({ id: "b" }), sess({ id: "gone", state: "closed" })];
  test("the session left last, if it is still there and open", () => {
    expect(previousSession("a", "b", sessions)).toBe("a");
    expect(previousSession("gone", "b", sessions)).toBeUndefined();
    expect(previousSession("removed", "b", sessions)).toBeUndefined();
  });
  test("never the session already open", () => {
    expect(previousSession("b", "b", sessions)).toBeUndefined();
    expect(previousSession(undefined, "b", sessions)).toBeUndefined();
    expect(previousSession("a", undefined, sessions)).toBe("a");
  });
});

describe("paletteKey", () => {
  const k = (key: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; repeat: boolean }> = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, ...o });
  const mac = { isMac: true, desktop: false };
  const pc = { isMac: false, desktop: false };
  test("⌘K and ⌘P on a Mac, Ctrl+K and Ctrl+P elsewhere", () => {
    expect(paletteKey(k("k", { metaKey: true }), mac)).toBe("palette");
    expect(paletteKey(k("K", { metaKey: true }), mac)).toBe("palette");
    expect(paletteKey(k("p", { metaKey: true }), mac)).toBe("files");
    expect(paletteKey(k("k", { ctrlKey: true }), pc)).toBe("palette");
    expect(paletteKey(k("p", { ctrlKey: true }), pc)).toBe("files");
  });
  test("Ctrl+K and Ctrl+P stay text keys in a Mac field; other modifiers and held keys do nothing", () => {
    expect(paletteKey(k("k", { ctrlKey: true }), mac)).toBeNull();
    expect(paletteKey(k("p", { ctrlKey: true }), mac)).toBeNull();
    expect(paletteKey(k("k", { metaKey: true }), pc)).toBeNull();
    expect(paletteKey(k("r", { metaKey: true, shiftKey: true }), mac)).toBeNull();
    expect(paletteKey(k("k", { metaKey: true, shiftKey: true }), mac)).toBeNull();
    expect(paletteKey(k("k", { metaKey: true, altKey: true }), mac)).toBeNull();
    expect(paletteKey(k("k", { metaKey: true, repeat: true }), mac)).toBeNull();
  });
  test("⌃Tab only in the desktop app (a browser keeps it), on every platform", () => {
    expect(paletteKey(k("Tab", { ctrlKey: true }), mac)).toBeNull();
    expect(paletteKey(k("Tab", { ctrlKey: true }), { isMac: true, desktop: true })).toBe("previous");
    expect(paletteKey(k("Tab", { ctrlKey: true }), { isMac: false, desktop: true })).toBe("previous");
    expect(paletteKey(k("Tab", { ctrlKey: true, shiftKey: true }), { isMac: true, desktop: true })).toBeNull();
  });
});
