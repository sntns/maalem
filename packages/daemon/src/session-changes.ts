import { existsSync } from "node:fs";
import type { TurnPart } from "@maalem/protocol";
import { errMsg, type Emit } from "./session-emit.js";
import { changedBetween, keepTrees, takeSnapshot, type Snapshot } from "./snapshots.js";
import type { Mount } from "./worktree-files.js";

/** A summary lists this many files per repository; the diff itself has them all. */
const MAX_TURN_FILES = 300;
const OUTSIDE_QUIET_MS = 15_000;

/** What changed in a session's worktrees, and when: the `turn_changes` entries of its log. */
export class TurnChanges {
  /** Where each worktree stood the last time it was looked at. */
  private marks = new Map<string, Snapshot>();
  private recording: Promise<void> = Promise.resolve();
  private outsideTimer?: ReturnType<typeof setTimeout>;

  constructor(private session: { id: string; mounts: Mount[]; emit: Emit; deleted(): boolean }) {}

  /**
   * Writes an entry for what changed since the last picture, and takes the next one. `outside`: not during a turn started
   * here (the agent driven from elsewhere, background work, or a person's own edits). Never throws: a repository that cannot
   * be pictured only means no summary.
   */
  record(outside: boolean): Promise<void> {
    clearTimeout(this.outsideTimer);
    this.recording = this.recording.then(async () => {
      const { id, mounts, emit, deleted } = this.session;
      const parts: TurnPart[] = [];
      for (const m of mounts) {
        try {
          const now = await takeSnapshot(m.dir);
          const before = this.marks.get(m.name);
          this.marks.set(m.name, now);
          if (!before) continue;
          const files = await changedBetween(m.dir, before, now);
          if (!files.length) continue;
          await keepTrees(m.dir, id, [before.tree, now.tree]);
          parts.push({ mount: m.name, from: before.tree, to: now.tree, files: files.slice(0, MAX_TURN_FILES), ...(files.length > MAX_TURN_FILES ? { more: files.length - MAX_TURN_FILES } : {}) });
        } catch (err) {
          this.marks.delete(m.name);
          if (existsSync(m.dir)) console.error(`[${id}] could not record the changes in ${m.name}:`, errMsg(err));
        }
      }
      if (parts.length && !deleted()) emit("turn_changes", { parts, ...(outside ? { outside: true } : {}) });
    });
    return this.recording;
  }

  /** Turns started elsewhere (the Claude app driving this session) have no end we are told of: look once the tools go quiet. */
  watchOutside(update: { sessionUpdate?: string; status?: string | null }): void {
    if (update.sessionUpdate === "user_message_chunk") void this.record(true);
    else if (update.sessionUpdate === "tool_call_update" && update.status === "completed") {
      clearTimeout(this.outsideTimer);
      this.outsideTimer = setTimeout(() => void this.record(true), OUTSIDE_QUIET_MS);
      this.outsideTimer.unref?.();
    }
  }
}
