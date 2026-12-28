import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { claudeAccount } from "./account.js";

const root = mkdtempSync(path.join(tmpdir(), "maalem-claude-account-"));
afterAll(() => rmSync(root, { recursive: true }));
const file = path.join(root, ".claude.json");
const read = (record: unknown) => (writeFileSync(file, typeof record === "string" ? record : JSON.stringify(record)), claudeAccount(file));

test("gives the name and email of the signed-in account, and nothing else of the record", async () => {
  expect(await read({ primaryApiKey: "secret", oauthAccount: { fullName: " Ana Diaz ", displayName: "Ana", emailAddress: "ana@example.test", accountUuid: "u1", organizationName: "Org" } })).toEqual({ name: "Ana Diaz", email: "ana@example.test" });
  expect(await read({ oauthAccount: { displayName: "Ana" } })).toEqual({ name: "Ana" });
});

test("gives nothing when nobody is signed in or the record cannot be read", async () => {
  expect(await read({ userID: "x" })).toBeUndefined();
  expect(await read({ oauthAccount: { fullName: 3, emailAddress: "  " } })).toBeUndefined();
  expect(await read("null")).toBeUndefined();
  expect(await read("{ broken")).toBeUndefined();
  expect(await claudeAccount(path.join(root, "missing.json"))).toBeUndefined();
});
