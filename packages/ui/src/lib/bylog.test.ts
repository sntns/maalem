import { describe, expect, it, vi } from "vitest";
import { byLog } from "./bylog";

describe("byLog", () => {
  it("reads a log again only when it grew or was asked otherwise, each session apart", () => {
    const read = vi.fn((events: unknown[], by: string) => `${events.length}${by}`);
    const of = byLog(read);
    const log = [{ seq: 1, ts: 1, kind: "x", data: null }];
    expect([of("a", log, "u"), of("a", log, "u"), of("b", log, "u")]).toEqual(["1u", "1u", "1u"]);
    expect(read).toHaveBeenCalledTimes(2);
    log.push({ seq: 2, ts: 2, kind: "x", data: null });
    expect(of("a", log, "u")).toBe("2u");
    expect(of("a", log, "v")).toBe("2v");
    expect(read).toHaveBeenCalledTimes(4);
  });
});
