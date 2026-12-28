import { eventAs, type ReviewCommit, type ReviewScope, type SessionEvent } from "@maalem/protocol";
import { diffAgainstBase, diffSince, git, withNewFiles, type Worktree } from "./git.js";
import { treeDiff } from "./snapshots.js";

export type ReviewMount = Worktree & { name: string };

const MAX_COMMITS = 200;
const names = (z: string) => z.split("\0").filter(Boolean);
/** Runs git in one folder. */
type Run = (args: string[]) => Promise<string>;
const inDir = (dir: string): Run => (args) => git(dir, args);
const ok = (dir: string, args: string[]) => quiet(inDir(dir), args);
const quiet = (run: Run, args: string[]) => run(args).then((s) => s.trim(), () => "");

/** The default branch, wherever this clone knows it: the remote's and the local one (a merge made here may not be pushed yet). */
export async function defaultRefs(run: Run): Promise<string[]> {
  const head = await quiet(run, ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"]);
  const name = head.replace(/^origin\//, "");
  const wanted = [head, "origin/main", "origin/master", name, "main", "master"].filter(Boolean);
  const found = await Promise.all([...new Set(wanted)].map(async (r) => ((await quiet(run, ["rev-parse", "-q", "--verify", `${r}^{commit}`])) ? r : "")));
  return found.filter(Boolean);
}

/** `git … --raw -z`: for each file, what became of it and the content it then has ("" when git does not say: not committed, or gone). */
function rawChanges(z: string): { path: string; is: string }[] {
  const l = names(z);
  const out: { path: string; is: string }[] = [];
  for (let i = 0; i + 1 < l.length; i += 2) {
    const [, , , to, status] = l[i]!.trim().split(" ");
    out.push({ path: l[i + 1]!, is: status === "D" ? "gone" : /^0*$/.test(to ?? "") ? "" : to! });
  }
  return out;
}

/**
 * Of these files, those that a default branch does not have as they are here: neither now, nor at some moment since it left this
 * branch (merged by squash, and changed again there since).
 */
export async function notLanded(run: Run, refs: string[], files: string[]): Promise<string[]> {
  let left = files;
  for (const ref of refs) {
    if (!left.length) break;
    const differs = new Map(rawChanges(await run(["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-abbrev", "--raw", "-z", ref, "--"])).map((x) => [x.path, x.is]));
    left = left.filter((f) => differs.has(f));
    if (!left.some((f) => differs.get(f))) continue;
    const only = left.length <= 500 ? left : [];
    const had = new Set(rawChanges(await run(["--literal-pathspecs", "-c", "log.showSignature=false", "log", "--format=", "--no-ext-diff", "--no-renames", "--no-abbrev", "--raw", "-z", `HEAD..${ref}`, "--", ...only])).map((x) => `${x.is} ${x.path}`));
    left = left.filter((f) => !had.has(`${differs.get(f)} ${f}`));
  }
  return left;
}

const isAncestor = (dir: string, a: string, b: string) => git(dir, ["merge-base", "--is-ancestor", a, b]).then(() => true, () => false);

/** Where the default branch is now, as this clone knows it: another answer means that what a session still has to land changed. */
export async function defaultTips(dir: string): Promise<string> {
  const refs = await defaultRefs(inDir(dir));
  return refs.length ? ok(dir, ["rev-parse", ...refs]) : "";
}

/**
 * The part of a session's work the default branch does not have: from which commit it is counted, and in which files (all of them
 * when no default branch is known). It is counted from where the branch last met that branch (never before the session's own
 * start), and a file that branch has as it is here (merged by squash, or a copy) is left out. Asked inside `withNewFiles`.
 */
async function pendingFiles(m: Worktree, refs: string[]): Promise<{ from: string; only?: string[] }> {
  if (!refs.length) return { from: m.base };
  let from = m.base;
  for (const ref of refs) {
    const met = await ok(m.dir, ["merge-base", ref, "HEAD"]);
    if (met && met !== from && (await isAncestor(m.dir, from, met))) from = met;
  }
  const run: Run = (args) => git(m.dir, ["--no-optional-locks", ...args]);
  return { from, only: await notLanded(run, refs, names(await run(["diff", "--no-renames", "--name-only", "-z", from, "--"]))) };
}

export const pendingOf = (m: Worktree) => withNewFiles(m, async () => pendingFiles(m, await defaultRefs(inDir(m.dir))));

export function pendingDiff(m: Worktree): Promise<string> {
  return withNewFiles(m, async () => {
    const { from, only } = await pendingFiles(m, await defaultRefs(inDir(m.dir)));
    if (!only) return diffSince(m.dir, from);
    const chunks: string[] = [];
    for (let i = 0; i < only.length; i += 500) chunks.push(await diffSince(m.dir, from, only.slice(i, i + 500)));
    return chunks.join("");
  });
}

async function commitsOf(m: ReviewMount, refs: string[]): Promise<ReviewCommit[]> {
  const log = await ok(m.dir, ["log", `-n${MAX_COMMITS}`, "--format=%H%x1f%ct%x1f%s", `${m.base}..HEAD`]);
  if (!log) return [];
  const notOnMain = new Set((await ok(m.dir, ["rev-list", "HEAD", "--not", m.base, ...refs])).split("\n"));
  return log.split("\n").map((l) => {
    const [hash, at, subject] = l.split("\x1f") as [string, string, string];
    return { mount: m.name, hash, subject, at: Number(at) * 1000, onMain: refs.length > 0 && !notOnMain.has(hash) };
  });
}

export async function reviewDiff(mounts: ReviewMount[], events: SessionEvent[], scope: ReviewScope, seq?: number): Promise<{ parts: { mount: string; diff: string }[]; commits: ReviewCommit[] }> {
  const turn = scope === "turn" ? events.find((e) => e.seq === seq && e.kind === "turn_changes") : undefined;
  const changes = turn && eventAs(turn, "turn_changes")?.data;
  if (scope === "turn" && !changes) throw new Error("no such turn");
  const done = await Promise.all(
    mounts.map(async (m) => {
      const refs = await defaultRefs(inDir(m.dir));
      const part = changes?.parts.find((p) => p.mount === m.name);
      const diff = changes ? (part ? await treeDiff(m.dir, part.from, part.to) : "") : scope === "pending" ? await pendingDiff(m) : await diffAgainstBase(m);
      return { part: { mount: m.name, diff }, commits: await commitsOf(m, refs) };
    }),
  );
  return { parts: done.map((d) => d.part), commits: done.flatMap((d) => d.commits) };
}
