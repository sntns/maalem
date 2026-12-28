import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type * as acp from "@agentclientprotocol/sdk/unstable";
import { ATTACHMENT_ID, ATTACHMENT_LIMITS, attachmentAllowed, attachmentKind, attachmentsProblem, baseMime, type AttachmentRef, type AttachmentUpload, type PromptCaps } from "@maalem/protocol";

/**
 * The pictures and files people send with their prompts. The event log only names them (`AttachmentRef`); the bytes are kept once per
 * session, named by their SHA-256, in `<data>/attachments/<session>/`: outside every worktree (the agent never finds them in its
 * folders, and a confined agent cannot read the data folder) and removed with the session. Nothing from the page is used as a path:
 * the name is only shown, and the file name is the hash the daemon computed.
 */
export const attachmentsDir = (dataDir: string, sessionId: string): string => path.join(dataDir, "attachments", sessionId);

const text = new TextDecoder("utf-8", { fatal: true });

/** The text of a file sent as text, or undefined when it is not UTF-8 text (a binary file other than a picture or a PDF). */
function asText(bytes: Buffer): string | undefined {
  if (bytes.includes(0)) return undefined;
  try {
    return text.decode(bytes);
  } catch {
    return undefined;
  }
}

/** Whether the bytes start as their (base) type says: the page's word is not taken for it. */
export function bytesMatch(mime: string, b: Buffer): boolean {
  const ascii = (from: number, to: number) => b.subarray(from, to).toString("latin1");
  switch (mime) {
    case "image/png":
      return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x);
    case "image/jpeg":
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/gif":
      return ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a";
    case "image/webp":
      return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
    case "application/pdf":
      return ascii(0, 5) === "%PDF-";
    default:
      return false;
  }
}

/** A declared type that says text is kept (`text/markdown`, `application/json`); anything else, or nothing, is plain text. */
function textMime(base: string): string {
  return /^(text\/[\w.+-]+|application\/([\w.+-]+\+)?(json|xml|javascript|typescript|yaml|x-yaml|toml|x-sh|sql|graphql))$/.test(base) ? base : "text/plain";
}

/** Bytes already stored for a session. */
async function storedBytes(dir: string): Promise<number> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const sizes = await Promise.all(names.filter((n) => ATTACHMENT_ID.test(n)).map((n) => stat(path.join(dir, n)).then((s) => s.size, () => 0)));
  return sizes.reduce((a, b) => a + b, 0);
}

export interface SaveOptions {
  /** The session is gone (removed meanwhile): nothing may be written, or its folder would come back. */
  gone?: () => boolean;
  /** Most bytes kept for one session (default `ATTACHMENT_LIMITS.sessionBytes`). */
  maxStored?: number;
}

/** Checks what the page sent against what the agent accepts, stores the bytes and returns what the log keeps. Throws a message for the person. */
export async function saveAttachments(dir: string, uploads: readonly AttachmentUpload[], caps: PromptCaps | undefined, o: SaveOptions = {}): Promise<AttachmentRef[]> {
  if (!uploads.length) return [];
  const decoded = uploads.map((u) => {
    const kind = attachmentKind(u.mime);
    const base = baseMime(u.mime);
    // the type that is logged and given to the agent: the base type alone (no parameters); for a file, a text type or plain text
    return { name: u.name, mime: kind === "text" ? textMime(base) : base, bytes: Buffer.from(u.data, "base64"), kind };
  });
  const problem = attachmentsProblem(decoded.map((d) => ({ name: d.name, mime: d.mime, size: d.bytes.length })));
  if (problem) throw new Error(problem);
  for (const d of decoded) {
    if (!attachmentAllowed(d.kind, caps)) throw new Error(d.kind === "image" ? `this agent does not accept pictures (${d.name})` : `this agent does not accept files (${d.name})`);
    if (d.kind === "text" && asText(d.bytes) === undefined) throw new Error(`${d.name}: only pictures (PNG, JPEG, GIF, WebP), PDFs and text files can be attached`);
    if (d.kind !== "text" && !bytesMatch(d.mime, d.bytes)) throw new Error(`${d.name}: its content is not what its type (${d.mime}) says`);
  }
  const files = decoded.map((d) => ({ ...d, id: createHash("sha256").update(d.bytes).digest("hex") }));
  const fresh = new Map(files.filter((f) => !existsSync(path.join(dir, f.id))).map((f) => [f.id, f.bytes.length]));
  const max = o.maxStored ?? ATTACHMENT_LIMITS.sessionBytes;
  if ((await storedBytes(dir)) + [...fresh.values()].reduce((a, b) => a + b, 0) > max)
    throw new Error(`this session keeps at most ${Math.round(max / (1024 * 1024))} MB of attachments: start a new session to send more`);
  const refs: AttachmentRef[] = [];
  for (const d of files) {
    const file = path.join(dir, d.id);
    if (!existsSync(file)) {
      if (o.gone?.()) throw new Error("this session was removed");
      await mkdir(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, d.bytes, { mode: 0o600 });
      await rename(tmp, file);
    }
    refs.push({ id: d.id, name: d.name, mime: d.mime, size: d.bytes.length, kind: d.kind });
  }
  return refs;
}

/** The bytes of one attachment, or undefined when the id is malformed or the file is gone. */
export async function readAttachment(dir: string, id: string): Promise<Buffer | undefined> {
  if (!ATTACHMENT_ID.test(id)) return undefined;
  return readFile(path.join(dir, id)).catch(() => undefined);
}

/**
 * The ACP content blocks of the attachments: a picture is an `image` block, a PDF an embedded `blob` resource, a text file an embedded
 * `text` resource. The resource's URI only names the file for the agent (`attachment:` scheme): no path of this machine is shown.
 */
export async function attachmentBlocks(dir: string, refs: readonly AttachmentRef[]): Promise<acp.ContentBlock[]> {
  const blocks: acp.ContentBlock[] = [];
  for (const r of refs) {
    const bytes = await readAttachment(dir, r.id);
    if (!bytes) throw new Error(`the attachment ${r.name} is no longer on this machine`);
    const uri = `attachment:${encodeURIComponent(r.name)}`;
    const mimeType = baseMime(r.mime); // a log written by hand or by another version: still only the base type goes out
    if (r.kind === "image") blocks.push({ type: "image", mimeType, data: bytes.toString("base64") });
    else if (r.kind === "pdf") blocks.push({ type: "resource", resource: { uri, mimeType, blob: bytes.toString("base64") } });
    else blocks.push({ type: "resource", resource: { uri, mimeType, text: bytes.toString("utf8") } });
  }
  return blocks;
}

/** Drops every attachment of a session (it is being removed). */
export const removeAttachments = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true });
