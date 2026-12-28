import type { CiAccess } from "@maalem/ext-api";
import type { CiRepo, CiRun, RepoInfo } from "@maalem/protocol";
import { errMsg } from "./session-emit.js";

/** Several pages, and the tab's own count, ask for the same list: one request to the forge serves them for this long. */
export const CI_FRESH_MS = 8_000;
/** What a page is given of a log: its end says why it failed. */
export const CI_LOG_MAX = 64 * 1024;

/** What is asked about: a pull request (`number`), or the default branch, of the repository one of `dirs` is a checkout of. `url`: it must be that one. */
export interface CiTarget {
  dirs: string[];
  number?: number;
  url?: string;
}

const same = (a: string | undefined, b: string) => a?.replace(/\/+$/, "") === b.replace(/\/+$/, "");

/** What the forges run on the repositories (their CI). Nothing of it is stored: the forge has it. */
export class Ci {
  private lists = new Map<string, { at: number; got: Promise<Omit<CiRepo, "repos">> }>();

  constructor(private readonly d: { forges(): CiAccess[]; now(): number }) {}

  private async find(dir: string): Promise<{ place: string; forge: CiAccess } | undefined> {
    for (const forge of this.d.forges()) {
      const place = await forge.place(dir);
      if (place) return { place, forge };
    }
    return undefined;
  }

  /** The repositories that are on a forge, each once, in their order. One that cannot be read says why, and hides no other. */
  async list(repos: Pick<RepoInfo, "id" | "name" | "path">[]): Promise<CiRepo[]> {
    const places = new Map<string, { forge: CiAccess; dir: string; ids: string[] }>();
    const found = await Promise.all(repos.map((r) => this.find(r.path)));
    for (const [i, r] of repos.entries()) {
      const f = found[i];
      if (!f) continue;
      const known = places.get(f.place);
      if (known) known.ids.push(r.id);
      else places.set(f.place, { forge: f.forge, dir: r.path, ids: [r.id] });
    }
    return Promise.all(
      [...places].map(async ([place, p]): Promise<CiRepo> => {
        try {
          return { ...(await this.fresh(place, p.forge, p.dir)), repos: p.ids };
        } catch (e) {
          return { name: place.replace(/^[^/]+\//, ""), repos: p.ids, runs: [], error: errMsg(e) };
        }
      }),
    );
  }

  private fresh(place: string, forge: CiAccess, dir: string): Promise<Omit<CiRepo, "repos">> {
    const now = this.d.now();
    const had = this.lists.get(place);
    if (had && now - had.at < CI_FRESH_MS) return had.got;
    const got = forge.repo(dir);
    this.lists.set(place, { at: now, got });
    got.catch(() => this.lists.get(place)?.got === got && this.lists.delete(place)); // asked again at once
    return got;
  }

  private async open(t: CiTarget): Promise<{ forge: CiAccess; dir: string; place: string; run: CiRun }> {
    let error: unknown;
    for (const dir of t.dirs) {
      const f = await this.find(dir);
      if (!f) continue;
      try {
        const run = await f.forge.run(dir, t.number);
        if (!t.url || same(run.url, t.url)) return { ...f, dir, run };
      } catch (e) {
        error = e; // a session can work on several repositories: the number may be another's
      }
    }
    throw error ?? new Error("no forge tells what it runs for this repository");
  }

  async run(t: CiTarget): Promise<CiRun> {
    return (await this.open(t)).run;
  }

  async log(t: CiTarget, job: string, step?: string): Promise<string> {
    const { forge, dir, run } = await this.open(t);
    const of = run.jobs.find((j) => j.id === job && j.log);
    if (!of) throw new Error("this job has no log yet");
    const at = step === undefined ? undefined : of.steps?.find((s) => s.name === step);
    return (await forge.log(dir, job, at)).slice(-CI_LOG_MAX);
  }

  /** Answers with the run as it was: the forge takes a moment to start again. */
  async rerun(t: CiTarget): Promise<CiRun> {
    const { forge, dir, place, run } = await this.open(t);
    await forge.rerun(dir, t.number);
    this.lists.delete(place);
    return run;
  }
}
