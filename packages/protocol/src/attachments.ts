// Pictures and files a person attaches to a prompt: what may be sent, how big, and what is kept of them in the event log.
import { z } from "zod";

const MIB = 1024 * 1024;

/**
 * Limits of one prompt's attachments. A prompt travels as one socket message (8 MiB at most, `maxPayload`; the WebRTC path refuses
 * more than 600 pieces of 16 KiB) and base64 makes the bytes a third bigger: 5.5 MiB of files is about 7.3 MiB of text, which leaves
 * room for the prompt's words. An image above 5 MB is refused by the model's API anyway.
 */
export const ATTACHMENT_LIMITS = {
  count: 10,
  imageBytes: 5 * MIB,
  pdfBytes: 5 * MIB,
  /** A text file goes whole into the model's context: a bigger one would mostly fill it. */
  textBytes: 512 * 1024,
  totalBytes: 5.5 * MIB,
  /** What the daemon keeps for one session, all prompts together: beyond it a new session is needed (the disk is the machine's). */
  sessionBytes: 200 * MIB,
} as const;

/** The base type, lower case and without parameters (`image/PNG; x=y` → `image/png`); `image/jpg`, which some systems send, is `image/jpeg`. */
export function baseMime(mime: string): string {
  const base = mime.split(";")[0]!.trim().toLowerCase();
  return base === "image/jpg" ? "image/jpeg" : base;
}

/** Image types the agent gets as `image` blocks (what the Messages API accepts). */
export const ATTACHMENT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export type AttachmentKind = "image" | "pdf" | "text";

/** What an attachment is, from its MIME type: an image of an accepted type, a PDF, or anything else, which must then be UTF-8 text. */
export function attachmentKind(mime: string): AttachmentKind {
  const base = baseMime(mime);
  if ((ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(base)) return "image";
  if (base === "application/pdf") return "pdf";
  return "text";
}

/** The most bytes an attachment of this kind may have. */
export const attachmentMaxBytes = (kind: AttachmentKind): number =>
  kind === "image" ? ATTACHMENT_LIMITS.imageBytes : kind === "pdf" ? ATTACHMENT_LIMITS.pdfBytes : ATTACHMENT_LIMITS.textBytes;

/** What the agent said it accepts in a prompt (`promptCapabilities` of its `initialize` answer). */
export interface PromptCaps {
  image?: boolean;
  embeddedContext?: boolean;
}

/** Whether an agent with these capabilities takes this kind: images need `image`, files are embedded resources (`embeddedContext`). */
export const attachmentAllowed = (kind: AttachmentKind, caps: PromptCaps | undefined): boolean => (kind === "image" ? caps?.image === true : caps?.embeddedContext === true);

/** Decoded size of a base64 string (no decoding needed). */
export function base64Bytes(b64: string): number {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

/** One attachment as the page sends it: a file name (only shown, never used as a path), its MIME type and its bytes in base64. */
export const attachmentUpload = z.object({
  name: z.string().trim().min(1).max(255),
  mime: z.string().max(200),
  data: z.base64().min(1),
});
export type AttachmentUpload = z.infer<typeof attachmentUpload>;

/** Why these attachments cannot go together, or undefined. Shared by the page (before sending) and the daemon (zod). */
export function attachmentsProblem(list: readonly { name: string; mime: string; size: number }[]): string | undefined {
  if (list.length > ATTACHMENT_LIMITS.count) return `at most ${ATTACHMENT_LIMITS.count} attachments`;
  let total = 0;
  for (const a of list) {
    const kind = attachmentKind(a.mime);
    if (a.size > attachmentMaxBytes(kind)) return `${a.name}: ${kind === "text" ? "a text file" : `a ${kind === "image" ? "picture" : "PDF"}`} may have at most ${Math.round(attachmentMaxBytes(kind) / 1024)} KB`;
    total += a.size;
  }
  if (total > ATTACHMENT_LIMITS.totalBytes) return `the attachments of one message may have at most ${Math.round(ATTACHMENT_LIMITS.totalBytes / 1024)} KB together`;
  return undefined;
}

/** The attachments of a `prompt` or `create` message, checked for count and sizes. */
export const attachmentUploads = z
  .array(attachmentUpload)
  .max(ATTACHMENT_LIMITS.count)
  .superRefine((list, ctx) => {
    const problem = attachmentsProblem(list.map((a) => ({ name: a.name, mime: a.mime, size: base64Bytes(a.data) })));
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/**
 * What the event log keeps of an attachment (`user_prompt`, `prompt_queued`): never its bytes. They are stored once by the daemon,
 * under the session, named by `id` (their SHA-256), and fetched by the page when shown (`attachment` message).
 */
export interface AttachmentRef {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
}

/** An attachment id: the SHA-256 of its bytes, in hex. */
export const ATTACHMENT_ID = /^[0-9a-f]{64}$/;
