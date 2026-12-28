import { describe, expect, test } from "vitest";
import type { SessionEvent } from "@maalem/protocol";
import { draftOptions, optionsToSend, parseKnown } from "./draftoptions";
import { startingOptions, type ConfigOption } from "./sessionmeta";

const modes = [{ value: "default", label: "Manual" }, { value: "plan", label: "Plan" }, { value: "auto", label: "Auto" }];
const opt = (id: string, currentValue: string | boolean, values: string[]): ConfigOption => ({ id, name: id, type: "select", currentValue, options: values.map((v) => ({ value: v, name: v.toUpperCase() })) });
const ev = (seq: number, kind: string, data: unknown) => ({ seq, ts: seq, kind, data }) as unknown as SessionEvent;

describe("options of a session not started yet", () => {
  test("an agent never seen only gets the core modes, starting from the default setting", () => {
    const o = draftOptions(undefined, modes, "plan");
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ id: "mode", currentValue: "plan", options: [{ value: "default", name: "Manual" }, { value: "plan", name: "Plan" }, { value: "auto", name: "Auto" }] });
    expect(draftOptions(undefined, modes, "nonsense")[0]!.currentValue).toBe("default");
  });
  test("what the agent offers comes back, its mode reset to the default setting", () => {
    const known = [opt("model", "default", ["default", "haiku"]), opt("mode", "bypassPermissions", ["default", "acceptEdits", "bypassPermissions"])];
    const o = draftOptions(known, modes, "acceptEdits");
    expect(o.map((x) => [x.id, x.currentValue])).toEqual([["model", "default"], ["mode", "acceptEdits"]]);
    expect(draftOptions(known, modes, "plan").find((x) => x.id === "mode")!.currentValue).toBe("default");
    expect(known[1]!.currentValue).toBe("bypassPermissions"); // the kept list is not changed
  });
  test("only what the person changed in the draft is sent", () => {
    const base = draftOptions([opt("model", "default", ["default", "haiku"]), opt("effort", "high", ["low", "high"])], modes, "default");
    expect(optionsToSend(base, {})).toEqual({});
    expect(optionsToSend(base, { effort: "high", mode: "default" })).toEqual({});
    expect(optionsToSend(base, { effort: "low", mode: "plan" })).toEqual({ effort: "low", mode: "plan" });
    expect(optionsToSend(base, { ghost: "x" })).toEqual({}); // not an option of the agent
  });
  test("the kept values are the agent's own start, not what the session was switched to later", () => {
    const configOptions = [opt("model", "default", ["default", "haiku"])];
    const events = [
      ev(1, "session_created", { configOptions }),
      ev(2, "update", { sessionUpdate: "config_option_update", configOptions: [opt("model", "haiku", ["default", "haiku"])] }),
    ];
    expect(startingOptions(events)?.[0]?.currentValue).toBe("default");
    expect(startingOptions(events.slice(1))).toBeUndefined(); // the creation is not in the part of the log the page has
  });
  test("a corrupt kept value cannot break the view: malformed entries are dropped", () => {
    expect(parseKnown("{not json")).toEqual({});
    expect(parseKnown("[1,2]")).toEqual({});
    expect(parseKnown("null")).toEqual({});
    expect(parseKnown(null)).toEqual({});
    const good = [opt("model", "default", ["default", "haiku"])];
    const kept = parseKnown(JSON.stringify({ a: good, b: "x", c: [null, 3, { id: 7 }], d: [{ id: "model", options: [null, { value: "x" }, 5] }] }));
    expect(kept.a).toEqual(good);
    expect(kept.b).toBeUndefined();
    expect(kept.c).toBeUndefined();
    expect(kept.d?.[0]?.options).toEqual([{ value: "x", name: "x" }]);
  });
});
