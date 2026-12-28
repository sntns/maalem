/**
 * The pages an agent publishes (Claude's artifacts): a copy of the file is taken when it is published, so it can be looked at from
 * Maalem. The path is the agent's word, so only a document from its worktrees or a temporary folder is taken, never Maalem's own data.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const ARTIFACT_TYPES = { ".html": "html", ".htm": "html", ".md": "markdown", ".svg": "svg" } as const;
export type ArtifactType = (typeof ARTIFACT_TYPES)[keyof typeof ARTIFACT_TYPES];
const MAX = 2 * 1024 * 1024;

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
};
const inside = (file: string, dir: string) => file === dir || file.startsWith(dir + path.sep);
const folder = (dataDir: string, session: string) => path.join(dataDir, "artifacts", session);

export interface Captured {
  id: string;
  type: ArtifactType;
  title: string;
}

/** Keeps a copy of `file`; undefined when it is not a document Maalem takes. */
export function captureArtifact(o: { dataDir: string; session: string; toolCallId: string; file: string; title?: string | undefined; mounts: string[] }): Captured | undefined {
  const file = real(path.resolve(o.mounts[0] ?? "/", o.file));
  if (!file) return undefined;
  const ext = path.extname(file).toLowerCase() as keyof typeof ARTIFACT_TYPES;
  const type = ARTIFACT_TYPES[ext];
  if (!type) return undefined;
  const roots = (dirs: string[]) => dirs.map(real).filter((d): d is string => !!d);
  const inWorktree = roots(o.mounts).some((d) => inside(file, d));
  const data = real(o.dataDir);
  if (!inWorktree && (!roots([os.tmpdir(), "/tmp"]).some((d) => inside(file, d)) || (data && inside(file, data)))) return undefined;
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > MAX) return undefined;
  const content = readFileSync(file, "utf8");
  const id = createHash("sha256").update(o.toolCallId).digest("hex").slice(0, 16);
  mkdirSync(folder(o.dataDir, o.session), { recursive: true });
  writeFileSync(path.join(folder(o.dataDir, o.session), `${id}.${type}`), content, { mode: 0o600 });
  const title = (o.title?.trim() || /<title>([^<]{1,200})<\/title>/i.exec(content)?.[1]?.trim() || path.basename(file)).slice(0, 200);
  return { id, type, title };
}

export function readArtifact(dataDir: string, session: string, id: string): { type: ArtifactType; content: string } | undefined {
  if (!/^[a-f0-9]{16}$/.test(id)) return undefined;
  for (const type of new Set(Object.values(ARTIFACT_TYPES))) {
    try {
      return { type, content: readFileSync(path.join(folder(dataDir, session), `${id}.${type}`), "utf8") };
    } catch {
      /* not of this type */
    }
  }
  return undefined;
}

export const dropArtifacts = (dataDir: string, session: string) => rmSync(folder(dataDir, session), { recursive: true, force: true });

/** The text a finished tool call answered with, however the agent sent it. */
export function toolOutput(update: { content?: unknown; rawOutput?: unknown }): string {
  const parts = Array.isArray(update.content) ? update.content.map((c) => (c as { content?: { text?: unknown } })?.content?.text) : [];
  const raw = typeof update.rawOutput === "string" ? update.rawOutput : update.rawOutput ? JSON.stringify(update.rawOutput) : "";
  return [...parts.filter((t): t is string => typeof t === "string"), raw].join("\n");
}
