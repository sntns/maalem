import { expect, test } from "vitest";
import { machineRows } from "./machines";

const m = (id: string, name: string, addedAt?: number) => ({ id, name, online: true, workspaces: [], ...(addedAt ? { addedAt } : {}) });

test("the day a machine was added is only told for those that share a name", () => {
  expect(machineRows([m("a", "odm", 1), m("b", "odm", 2), m("c", "laptop", 3)]).map((x) => x.addedAt)).toEqual([1, 2, undefined]);
  expect(machineRows([m("a", "odm"), m("b", "odm")]).map((x) => x.addedAt)).toEqual([undefined, undefined]); // an older service
});
