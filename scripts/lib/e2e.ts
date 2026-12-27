import { type ChildProcess, execFileSync, spawn, type StdioOptions } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Wire } from "./wire.js";

/** What the end-to-end scripts share: the report, throwaway repositories and a daemon of their own. */

const t0 = Date.now();
export const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

let failures = 0;
export function check(ok: boolean, what: string, extra = "") {
  if (!ok) failures++;
  log(ok ? "PASS" : "FAIL", what, extra);
}
/** The verdict, and the exit code that goes with it. */
export function finish(note = ""): never {
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CHECKS PASSED", note);
  process.exit(failures ? 1 : 0);
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** git in a folder, with an identity that does not depend on the machine's. */
export const gitIn = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=machine", "-c", "user.email=machine@host", ...args], { cwd, encoding: "utf8" }).trim();

/** A repository with one commit; returns its real top folder (macOS hides `/private` behind `/var`). */
export function makeRepo(dir: string, files: Record<string, string> = { "README.md": `# ${path.basename(dir)}\n` }): string {
  mkdirSync(dir, { recursive: true });
  gitIn(dir, "init", "-q");
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", "init");
  return gitIn(dir, "rev-parse", "--show-toplevel");
}

export type Daemon = ChildProcess & { /** Everything it printed on its standard output. */ out: string };

/** A daemon of this checkout on `port`, resolved once it listens. */
export function startDaemon(o: { port: number; dataDir: string; env?: Record<string, string>; args?: string[]; stdin?: Extract<StdioOptions, unknown[]>[number] }): Promise<Daemon> {
  const child = spawn("bun", ["packages/daemon/src/main.ts", ...(o.args ?? [])], {
    env: { ...process.env, MAALEM_OWNER: "Tester", ...o.env, PORT: String(o.port), MAALEM_DATA: o.dataDir },
    stdio: [o.stdin ?? "ignore", "pipe", "pipe"],
  }) as Daemon;
  child.out = "";
  child.stderr!.on("data", (d) => process.stderr.write(`  [daemon] ${d}`));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("daemon did not start")), 20_000);
    child.stdout!.on("data", (d) => {
      child.out += d;
      if (child.out.includes("maalem daemon")) (clearTimeout(timer), resolve(child));
    });
  });
}
export const exited = (c: ChildProcess) => new Promise<void>((r) => (c.exitCode !== null || c.signalCode !== null ? r() : c.once("exit", () => r())));
/** Asks it to stop, and waits until it has. */
export const stopDaemon = (c: ChildProcess) => (c.kill("SIGINT"), exited(c));

export const ownerToken = (dataDir: string) => readFileSync(path.join(dataDir, "owner.token"), "utf8").trim();

/** Sends something the daemon must refuse, and checks that it says why. */
export async function expectError(wire: Wire, what: string, action: () => void, needle: string, ms = 15_000) {
  wire.errors.length = 0;
  action();
  await wire.until(what, () => wire.errors.length > 0, ms);
  check(wire.errors[0]!.includes(needle), what, `(${wire.errors[0]})`);
}
