import type { HandoffInfo } from "@maalem/protocol";
import { t } from "@/i18n";

/** What keeps a green pull request from being merged without a person, as the daemon stored it with its question. */
const WHY = ["mode", "ciConfig", "checks", "forge", "files", "workspaceChecks", "branch", "unsaved", "draft"] as const;

/** Maalem's own question about a pull request whose CI passed: merge it? Undefined for what an agent asked. */
export function mergeAsked(h: Pick<HandoffInfo, "kind" | "text">): { url: string; number: number; why: (typeof WHY)[number][] } | undefined {
  if (h.kind !== "action") return undefined;
  try {
    const { followed, number, why } = JSON.parse(h.text) as { followed?: unknown; number?: unknown; why?: unknown };
    if (typeof followed !== "string" || typeof number !== "number") return undefined;
    return { url: followed, number, why: WHY.filter((w) => Array.isArray(why) && why.includes(w)) };
  } catch {
    return undefined;
  }
}

/** A pending request in one sentence, for where it is answered. */
export function requestSaid(h: Pick<HandoffInfo, "kind" | "text" | "summary">): string {
  const m = mergeAsked(h);
  if (!m) return h.summary;
  const why = m.why.filter((w) => w !== "mode").map((w) => t(`requests.why.${w}`));
  return [t("requests.merge", { number: m.number }), ...(why.length ? [t("requests.because", { why: why.join(", ") })] : [])].join(" ");
}
