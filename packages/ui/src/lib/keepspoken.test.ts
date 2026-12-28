import { beforeEach, expect, test, vi } from "vitest";

vi.hoisted(() => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  Object.assign(globalThis, { localStorage: storage, sessionStorage: storage });
});
vi.mock("@/stores/maalem", () => ({ useMaalem: () => ({}) }));
vi.mock("@/stores/editor", () => ({ useEditor: () => ({}) }));
import { composerDraft, newSessionDraftKey } from "./composerdraft";
import { drafts, keepSpoken } from "./newsession";

beforeEach(() => void Object.keys(drafts).forEach((k) => delete drafts[k]));

test("what was dictated for a composer that left the screen joins the text kept for it", () => {
  composerDraft("s1").text = "Fix the";
  keepSpoken("s1", "login page.");
  expect(composerDraft("s1").text).toBe("Fix the login page.");
});
test("for a new session, in the view's own copy too: it is the one shown on the way back", () => {
  drafts[""] = "Fix the";
  composerDraft(newSessionDraftKey("")).text = "Fix the";
  keepSpoken(newSessionDraftKey(""), "login page.");
  expect([drafts[""], composerDraft(newSessionDraftKey("")).text]).toEqual(["Fix the login page.", "Fix the login page."]);
  composerDraft(newSessionDraftKey("t1")).text = "Stored"; // read back after a reload, the view not opened yet
  keepSpoken(newSessionDraftKey("t1"), "text.");
  expect(drafts.t1).toBe("Stored text.");
});
