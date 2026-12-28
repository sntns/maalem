/** What a forge runs on a commit (its CI), as a page shows it. Names, notes and logs were written by whoever can push: text, never markup. */
export type CiState = "queued" | "running" | "passed" | "failed" | "skipped";

export interface CiStep {
  name: string;
  state: CiState;
  startedAt?: number;
  endedAt?: number;
}

/** What a failed job says of itself: a message, on a line of a file when it knows which. */
export interface CiNote {
  message: string;
  path?: string;
  line?: number;
}

export interface CiJob {
  id: string;
  name: string;
  /** The workflow it belongs to; none for a check another service reports. */
  workflow?: string;
  state: CiState;
  startedAt?: number;
  endedAt?: number;
  url?: string;
  /** Its log can be asked for (`ci_log`). */
  log?: true;
  /** Only when one run is asked for, or for a job at work. */
  steps?: CiStep[];
  notes?: CiNote[];
}

/** The CI of one branch: a pull request's (`number`), or the default branch's. */
export interface CiRun {
  branch: string;
  number?: number;
  /** The pull request's title, or the commit's. */
  title: string;
  author?: string;
  url?: string;
  base?: string;
  sha: string;
  /** When its commit was made. */
  at: number;
  draft?: true;
  conflict?: true;
  state: CiState | "none";
  jobs: CiJob[];
}

/** One repository of a forge, and the registered ones that are it (a checkout and a worktree of it are two). */
export interface CiRepo {
  name: string;
  repos: string[];
  runs: CiRun[];
  /** Open pull requests left out. */
  more?: number;
  error?: string;
}

/** What jobs come to: one failure is a failure, whatever still runs. */
export function ciStateOf(jobs: readonly Pick<CiJob, "state">[]): CiRun["state"] {
  const some = (s: CiState) => jobs.some((j) => j.state === s);
  if (some("failed")) return "failed";
  if (some("running")) return "running";
  if (some("queued")) return some("passed") ? "running" : "queued";
  return some("passed") ? "passed" : "none";
}
