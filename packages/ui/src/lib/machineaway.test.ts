import type { RelayDaemonInfo } from "@maalem/protocol";
import { describe, expect, it } from "vitest";
import { machineAway, SILENT_AFTER_MS, workspaceThere } from "./machineaway";

const machine = (id: string, online: boolean, workspaces: string[] = [], lastSeen?: number): RelayDaemonInfo => ({ id, name: `pc-${id}`, online, workspaces: workspaces.map((w) => ({ id: w, name: w })), ...(lastSeen ? { lastSeen } : {}) });

describe("a machine out of reach", () => {
  it("is told at once when the service says it is offline, with the machines that answer", () => {
    const daemons = [machine("a", false, ["w"], 5), machine("b", false, ["w"]), machine("c", true), machine("d", true, ["w"])];
    const away = machineAway({ connected: false, current: "a", daemons, waitedMs: 0 });
    expect(away).toMatchObject({ reason: "offline", name: "pc-a", lastSeen: 5 });
    expect(away!.others.map((d) => d.id)).toEqual(["d", "c"]);
  });
  it("is told after a while when it is said to be online and does not answer", () => {
    const o = { connected: false, current: "a", daemons: [machine("a", true)] };
    expect(machineAway({ ...o, waitedMs: SILENT_AFTER_MS - 1 })).toBeUndefined();
    expect(machineAway({ ...o, waitedMs: SILENT_AFTER_MS })).toEqual({ reason: "silent", name: "pc-a", others: [] });
  });
  it("is told without the hosted service too, and never while connected", () => {
    expect(machineAway({ connected: false, waitedMs: SILENT_AFTER_MS })).toEqual({ reason: "silent", others: [] });
    expect(machineAway({ connected: true, current: "a", daemons: [machine("a", false)], waitedMs: SILENT_AFTER_MS })).toBeUndefined();
  });
  it("opens the same workspace there when it has it, else its first", () => {
    expect(workspaceThere(machine("d", true, ["x", "w"]), "w")).toBe("w");
    expect(workspaceThere(machine("d", true, ["x", "y"]), "w")).toBe("x");
    expect(workspaceThere(machine("d", true), "w")).toBe("");
  });
});
