import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

/** Claude Code's own record of who is signed in (`CLAUDE_CONFIG_DIR` moves it). Its tokens are elsewhere and never read. */
const recordFile = () => path.join(process.env.CLAUDE_CONFIG_DIR || homedir(), ".claude.json");

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/** The name and email of the Claude account signed in on this machine: these two fields and nothing else of the record. */
export async function claudeAccount(file = recordFile()): Promise<{ name?: string; email?: string } | undefined> {
  let account: Record<string, unknown> | undefined;
  try {
    account = (JSON.parse(await readFile(file, "utf8")) as { oauthAccount?: Record<string, unknown> } | null)?.oauthAccount;
  } catch {
    return undefined; // never signed in, or an unreadable record
  }
  const name = text(account?.fullName, 60) ?? text(account?.displayName, 60);
  const email = text(account?.emailAddress, 200);
  return name || email ? { ...(name ? { name } : {}), ...(email ? { email } : {}) } : undefined;
}
