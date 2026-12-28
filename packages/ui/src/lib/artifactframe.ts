import type { SessionEvent } from "@maalem/protocol";

/**
 * A page an agent wrote, made ready for a sandboxed frame: scripts run, in an origin of their own that reaches nothing of Maalem's,
 * and the policy put before anything else lets it load from nowhere but the two CDNs artifacts use.
 */
const CDN = "https://cdnjs.cloudflare.com https://cdn.jsdelivr.net";
export const ARTIFACT_CSP = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' ${CDN}`,
  `style-src 'unsafe-inline' ${CDN}`,
  "img-src data: blob:",
  "media-src data: blob:",
  `font-src data: ${CDN}`,
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

export const framed = (content: string) =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${ARTIFACT_CSP}"><meta name="viewport" content="width=device-width, initial-scale=1">${content}`;

export interface Published {
  id: string;
  type: "html" | "markdown" | "svg";
  title: string;
  url: string;
  ts: number;
}

/** What a session published, newest first; publishing again to the same address replaces the older copy. */
export function publishedPages(events: SessionEvent[]): Published[] {
  const byUrl = new Map<string, Published>();
  for (const e of events) {
    if (e.kind !== "artifact") continue;
    const d = e.data as Omit<Published, "ts">;
    byUrl.delete(d.url);
    byUrl.set(d.url, { ...d, ts: e.ts });
  }
  return [...byUrl.values()].reverse();
}
