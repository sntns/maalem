import { describe, expect, it } from "vitest";
import { readPlace, writePlace } from "./place";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("place", () => {
  it("survives the tab: the last one used on the device seeds a new page", () => {
    const device = memory();
    writePlace({ session: "s1", view: { kind: "task", id: "t1" }, detail: true }, memory(), device);
    expect(readPlace(memory(), device)).toEqual({ session: "s1", view: { kind: "task", id: "t1" }, detail: true });
  });

  it("gives each window reopened on a workspace its own place back", () => {
    const device = memory();
    writePlace({ session: "a" }, memory(), device, "w1");
    writePlace({ session: "b" }, memory(), device, "w2");
    expect(readPlace(memory(), device, "w1").session).toBe("a");
    expect(readPlace(memory(), device, "w2").session).toBe("b");
    expect(readPlace(memory(), device, "w3").session).toBe("b");
  });

  it("keeps a tab on its own place", () => {
    const tab = memory();
    const device = memory();
    writePlace({ session: "mine" }, tab, device);
    writePlace({ session: "other" }, memory(), device);
    expect(readPlace(tab, device).session).toBe("mine");
  });

  it("forgets pages that cannot be opened again, and anything unreadable", () => {
    const tab = memory();
    writePlace({ view: { kind: "audit" } }, tab, memory());
    expect(readPlace(tab, memory()).view).toBeUndefined();
    tab.setItem("maalem.place", "not json");
    expect(readPlace(tab, memory())).toEqual({});
  });

  it("opens again on the Overview", () => {
    const tab = memory();
    writePlace({ view: { kind: "overview" } }, tab, memory());
    expect(readPlace(tab, memory()).view).toEqual({ kind: "overview" });
  });
});
