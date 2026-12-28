import { describe, expect, it } from "vitest";
import { setLocale } from "@/i18n";
import { mergeAsked, requestSaid } from "./requests";

const h = (text: object) => ({ kind: "action" as const, summary: "Session x asks", text: JSON.stringify(text) });

describe("requests", () => {
  it("reads Maalem's question about a green pull request, with what keeps it from going alone", () => {
    setLocale("en");
    const asked = h({ action: "pr_merge", followed: "https://f/o/r/pull/7", number: 7, why: ["ciConfig", "nonsense"] });
    expect(mergeAsked(asked)).toEqual({ url: "https://f/o/r/pull/7", number: 7, why: ["ciConfig"] });
    expect(requestSaid(asked)).toBe("CI passed: merge pull request #7? It waits for you: it changes the CI.");
    expect(requestSaid(h({ action: "pr_merge", followed: "u", number: 7, why: ["mode"] }))).toBe("CI passed: merge pull request #7?");
  });
  it("leaves an agent's own request in its words", () => {
    expect(mergeAsked(h({ action: "stop", target: "a" }))).toBeUndefined();
    expect(requestSaid(h({ action: "stop", target: "a" }))).toBe("Session x asks");
    expect(mergeAsked({ kind: "action", text: "{" })).toBeUndefined();
  });
});
