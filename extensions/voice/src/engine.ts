import type { Subprocess } from "bun";
import type { Answered, Asked } from "./worker.js";

/** The process that holds the model (0.6 to 1.4 GB, more after long recordings) goes away when nobody has spoken for this long. It loads again in a second, while one speaks. */
const IDLE = 60_000;
/** What a recording may take besides its own length: five minutes take some fifteen seconds here, a slow machine much more. */
const PATIENCE = 60_000;
/** What the process needs of the daemon's environment: nothing of its credentials. */
const KEPT = ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "SystemRoot", "LANG"];

/** Words of the trade, that a sentence in another language would otherwise bend. */
const TRADE = ["pull request", "typecheck", "worktree", "workspace", "commit", "push", "merge", "rebase", "build", "frontend", "backend", "logs", "daemon", "review", "refactor", "GitHub", "Claude", "Maalem"];
const MAX_WORDS = 60;
/** The words to favour: ours, then the caller's. "/" separates them for the engine, and a word it cannot spell is left out. */
export function favoured(words: readonly string[]): string[] {
  return [...new Set([...TRADE, ...words.map((w) => w.replace(/[_/-]+/g, " ").trim()).filter((w) => /^\p{L}[\p{L}\d ]{2,30}$/u.test(w))])].slice(0, MAX_WORDS);
}

interface Job { asked: Asked; patience: number; done(text: string): void; failed(e: Error): void }

/** Runs the worker (`worker.ts`) when there is something to write down, one recording at a time. */
export class SpeechEngine {
  private child?: Subprocess;
  private readonly queue: Job[] = [];
  private job?: Job;
  private late?: ReturnType<typeof setTimeout>;
  private seq = 0;
  private idle?: ReturnType<typeof setTimeout>;

  constructor(private readonly o: { command: string[]; log(line: string): void; idle?: number; patience?: number }) {}

  /** Loads the model ahead: somebody started to speak. */
  warm(): void {
    this.running();
  }

  private running(): Subprocess {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => (this.job ? this.running() : this.stop()), this.o.idle ?? IDLE);
    this.idle.unref?.();
    if (this.child) return this.child;
    const child: Subprocess = Bun.spawn(this.o.command, {
      env: Object.fromEntries(KEPT.flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]!]]))),
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      serialization: "advanced",
      ipc: (m: Answered) => {
        if ("ready" in m || m.id !== this.job?.asked.id) return;
        this.over((j) => ("text" in m ? j.done(m.text) : j.failed(new Error(m.error))));
      },
      onExit: (_p, code, signal) => {
        if (this.child !== child) return; // stopped by us, or replaced
        this.child = undefined;
        this.o.log(`the transcription process ended (${signal ?? code})`);
        this.over((j) => j.failed(new Error("the transcription stopped unexpectedly")));
      },
    });
    return (this.child = child);
  }

  write(samples: Int16Array, rate: number, words: readonly string[]): Promise<string> {
    return new Promise((done, failed) => {
      const patience = this.o.patience ?? PATIENCE + (samples.length / rate) * 1000;
      this.queue.push({ asked: { id: ++this.seq, samples, rate, words: favoured(words) }, patience, done, failed });
      this.next();
    });
  }
  private next(): void {
    if (this.job || !this.queue.length) return;
    const job = (this.job = this.queue.shift()!);
    // counted from its own turn: waiting for the others is not being stuck
    this.late = setTimeout(() => {
      this.stop(); // the next one gets a process of its own
      this.over((j) => j.failed(new Error("the transcription takes too long")));
    }, job.patience);
    try {
      this.running().send(job.asked);
    } catch (e) {
      this.stop();
      this.over((j) => j.failed(e instanceof Error ? e : new Error(String(e))));
    }
  }
  /** The recording in hand is dealt with, one way or another: on to the next. */
  private over(tell: (job: Job) => void): void {
    clearTimeout(this.late);
    const job = this.job;
    this.job = undefined;
    if (job) tell(job);
    this.next();
  }

  private stop(): void {
    clearTimeout(this.idle);
    const child = this.child;
    this.child = undefined;
    child?.kill();
  }
  dispose(): void {
    this.stop();
    const left = this.queue.splice(0);
    const why = new Error("the transcription was stopped");
    this.over((j) => j.failed(why));
    for (const j of left) j.failed(why);
  }
}
