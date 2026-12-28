import { reactive } from "vue";
import { attachmentAllowed, attachmentKind, attachmentMaxBytes, ATTACHMENT_LIMITS, type AttachmentKind, type AttachmentUpload, type PromptCaps } from "@maalem/protocol";

/**
 * Pictures and files attached in the composer before they are sent (pasted, dropped or picked). They stay in memory only, per composer
 * key (a session, or the new-session view): a few megabytes do not belong in localStorage, so a reload drops them.
 */
export interface PendingAttachment extends AttachmentUpload {
  /** Unique in its composer (two files may share a name). */
  key: number;
  size: number;
  kind: AttachmentKind;
}

/** Why a file cannot be attached: a message key of `composer` and its values. */
export interface AttachRefusal {
  key: "attachNoImages" | "attachNoFiles" | "attachTooBig" | "attachTooMany" | "attachTotal" | "attachBinary";
  values: Record<string, string | number>;
}

/** What the agent of these events said it accepts in a prompt (its last `initialized`), or undefined when it never started yet. */
export function promptCapsOf(events: readonly { kind: string; data: unknown }[]): PromptCaps | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind === "initialized") return (e.data as { agentCapabilities?: { promptCapabilities?: PromptCaps } } | null)?.agentCapabilities?.promptCapabilities ?? {};
  }
  return undefined;
}

/** What the paperclip can offer: everything while the agent is not known yet (the daemon decides when it starts), else what it declared. */
export function offered(caps: PromptCaps | undefined): { images: boolean; files: boolean } {
  return caps ? { images: attachmentAllowed("image", caps), files: attachmentAllowed("text", caps) } : { images: true, files: true };
}

const EXT_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", pdf: "application/pdf" };

/** The MIME type of a picked file: the browser's, else from its extension for pictures and PDFs (some systems give none). */
export function fileMime(f: { name: string; type: string }): string {
  if (f.type) return f.type;
  return EXT_MIME[f.name.slice(f.name.lastIndexOf(".") + 1).toLowerCase()] ?? "";
}

const kb = (n: number) => Math.round(n / 1024);

/** Whether one more file may join the ones already attached, given what the agent accepts. Undefined = it may. */
export function refusal(current: readonly { size: number }[], f: { name: string; mime: string; size: number }, caps: PromptCaps | undefined): AttachRefusal | undefined {
  const kind = attachmentKind(f.mime);
  const can = offered(caps);
  if (kind === "image" ? !can.images : !can.files) return { key: kind === "image" ? "attachNoImages" : "attachNoFiles", values: { name: f.name } };
  if (current.length >= ATTACHMENT_LIMITS.count) return { key: "attachTooMany", values: { max: ATTACHMENT_LIMITS.count } };
  if (f.size > attachmentMaxBytes(kind)) return { key: "attachTooBig", values: { name: f.name, max: kb(attachmentMaxBytes(kind)) } };
  if (current.reduce((n, a) => n + a.size, f.size) > ATTACHMENT_LIMITS.totalBytes) return { key: "attachTotal", values: { max: kb(ATTACHMENT_LIMITS.totalBytes) } };
  return undefined;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** Whether these bytes read as text (what the daemon accepts for a file that is neither a picture nor a PDF). */
export function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    utf8.decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Bytes to base64, in slices (a spread of megabytes would overflow the call stack). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A name for a picture pasted without one (a screenshot): `capture-1.png`. */
export function pastedName(mime: string, n: number): string {
  const ext = mime === "image/jpeg" ? "jpg" : (mime.split("/")[1] ?? "png");
  return `capture-${n}.${ext}`;
}

/** A size as people read it. */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** What goes over the wire (the composer's own `key` stays here). */
export const toUploads = (list: readonly PendingAttachment[]): AttachmentUpload[] => list.map(({ name, mime, data }) => ({ name, mime, data }));

/**
 * Pictures of prompts the transcript has shown, by `<session>\0<id>`, at most `max`: the oldest is dropped (fetched again if shown
 * again), so a long session does not keep every picture in the page. `found: false` = the daemon no longer has it.
 */
export function boundedCache<V>(max: number) {
  const map = reactive(new Map<string, V>()) as Map<string, V>;
  return {
    get: (k: string) => map.get(k),
    has: (k: string) => map.has(k),
    put(k: string, v: V) {
      map.delete(k);
      map.set(k, v);
      while (map.size > max) map.delete(map.keys().next().value!);
    },
    get size() {
      return map.size;
    },
  };
}
export const promptPictures = boundedCache<{ found: boolean; mime?: string; data?: string }>(24);

// One reactive list per composer key, in memory only, made once: a plain map, so reading it in a computed never writes reactive state.
const pending = new Map<string, PendingAttachment[]>();
export function pendingFor(key: string): PendingAttachment[] {
  let list = pending.get(key);
  if (!list) pending.set(key, (list = reactive<PendingAttachment[]>([])));
  return list;
}
export const clearPending = (key: string) => void pendingFor(key).splice(0);
