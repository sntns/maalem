import type { UiApi } from "@maalem/ext-api";
import { expect, it } from "bun:test";
import { hostedHere } from "./hosted";

/** A page on `repos`; `answer(on, of)` is the daemon's: which repositories are on the forge, among those it looked at. */
function setup(repos: string[]) {
  const page = { repos };
  let asked = 0;
  let told: (d: unknown) => void = () => {};
  const api = { workspaceRepos: () => page.repos.map((id) => ({ id, name: id })), on: (_type: string, h: typeof told) => ((told = h), () => {}), send: () => void asked++ } as unknown as UiApi;
  return { page, here: hostedHere(api), answer: (on: string[], of: string[]) => told({ repos: on, of }), asked: () => asked };
}
const tick = () => new Promise((r) => setTimeout(r, 1));

it("is unknown until the daemon has answered, then yes or no; asked once per set of repositories", async () => {
  const s = setup(["r1", "r2"]);
  expect(s.here()).toBeUndefined();
  expect(s.here()).toBeUndefined();
  await tick();
  expect(s.asked()).toBe(1);
  s.answer(["r2"], ["r1", "r2"]);
  expect(s.here()).toBe(true);
  s.page.repos = ["r1"];
  expect(s.here()).toBe(false);
});
it("another workspace is unknown until its own answer, whatever order the answers come in", () => {
  const s = setup(["r1"]);
  s.here();
  s.page.repos = ["r2"];
  expect(s.here()).toBeUndefined();
  s.answer(["r1"], ["r1"]); // the one asked for the workspace just left
  expect(s.here()).toBeUndefined();
  s.answer([], ["r2"]);
  expect(s.here()).toBe(false);
});
it("a workspace without a repository is on no forge, and nothing is asked", async () => {
  const s = setup([]);
  expect(s.here()).toBe(false);
  await tick();
  expect(s.asked()).toBe(0);
});
