import type { CiState, SessionPullRequest, SessionSummary } from "@maalem/protocol";
import { t } from "@/i18n";
import type { TabState } from "@/lib/sessionviews";

const isRed = (p: SessionPullRequest) => p.ci === "failed" || !!p.conflict || !!p.stopped;
export const openPulls = (s: Pick<SessionSummary, "pullRequests"> | null | undefined): SessionPullRequest[] => (s?.pullRequests ?? []).filter((p) => p.state === "open");

/** The pull request that says where a session is: among those still open the one in trouble, else the last; else the last one it opened. */
export function currentPull(s: Pick<SessionSummary, "pullRequests"> | null | undefined): SessionPullRequest | undefined {
  const open = openPulls(s);
  return open.findLast(isRed) ?? open.findLast((p) => p.ci === "running") ?? open.at(-1) ?? s?.pullRequests?.at(-1);
}

/** The sign of a pull request (a session's tab, a list): none when there is nothing to follow. */
export function pullMark(p: SessionPullRequest): CiState | undefined {
  if (p.state !== "open") return undefined;
  return isRed(p) ? "failed" : p.ci === "none" ? undefined : p.ci;
}

/** What the session's tab says: a sign for what is still open, with how many when there are several. Nothing once all is merged or closed. */
export function pullTab(s: Pick<SessionSummary, "pullRequests"> | null | undefined): TabState | undefined {
  const open = openPulls(s), p = currentPull(s);
  if (!open.length || !p) return undefined;
  const mark = pullMark(p);
  if (!mark && open.length < 2) return undefined;
  return { text: open.length > 1 ? String(open.length) : "", tone: "quiet", title: `#${p.number} ${pullSaid(p).text}`, ...(mark ? { mark } : {}) };
}

/** Where a pull request is, in words: what stops it first. */
export function pullSaid(p: SessionPullRequest): TabState {
  if (p.state !== "open") return { text: t(`pulls.${p.state}`), tone: p.state === "merged" ? "good" : "quiet" };
  if (p.ci === "failed") return { text: t("pulls.ci.failed"), tone: "bad" };
  if (p.conflict) return { text: t("pulls.conflict"), tone: "bad" };
  return { text: t(p.ci === "none" ? (p.draft ? "pulls.draft" : "pulls.open") : `pulls.ci.${p.ci}`), tone: p.ci === "passed" ? "good" : "quiet" };
}
