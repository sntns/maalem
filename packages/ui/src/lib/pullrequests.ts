import type { SessionPullRequest, SessionSummary } from "@maalem/protocol";
import { t } from "@/i18n";
import type { TabState } from "@/lib/sessionviews";

/** The pull request that says where a session is: the last one still open, else the last one it opened. */
export function currentPull(s: Pick<SessionSummary, "pullRequests"> | null | undefined): SessionPullRequest | undefined {
  const all = s?.pullRequests ?? [];
  return all.findLast((p) => p.state === "open") ?? all.at(-1);
}

/** Where a pull request is, in words: what stops it first. */
export function pullSaid(p: SessionPullRequest): TabState {
  if (p.state !== "open") return { text: t(`pulls.${p.state}`), tone: p.state === "merged" ? "good" : "quiet" };
  if (p.ci === "failed") return { text: t("pulls.ci.failed"), tone: "bad" };
  if (p.conflict) return { text: t("pulls.conflict"), tone: "bad" };
  return { text: t(p.ci === "none" ? (p.draft ? "pulls.draft" : "pulls.open") : `pulls.ci.${p.ci}`), tone: p.ci === "passed" ? "good" : "quiet" };
}

/** Everything `pullSaid` may answer: the room its tab keeps. */
export const pullStates = (): string[] => ["ci.failed", "ci.passed", "ci.running", "conflict", "merged", "closed", "draft", "open"].map((k) => t(`pulls.${k}`));
