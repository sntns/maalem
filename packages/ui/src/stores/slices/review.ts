import { foldTurnsSeen, type ClientMessage, type ReviewComment, type ReviewScope, type SessionEvent, type UserInfo } from "@maalem/protocol";
import { computed, ref, type Ref } from "vue";
import { defaultTarget, type Turn, unseenTurns as unseenOf } from "@/lib/turns";

/** Review comments of the selected session. They live in the daemon (SQLite): shared by every client and kept across restarts. */
export function createReview(d: { send: (m: ClientMessage) => void; selectedId: Ref<string | null>; events: Record<string, SessionEvent[]>; me: Ref<UserInfo | undefined>; turns?: () => Turn[] }) {
  const { send, selectedId, events, me } = d;
  const turns = d.turns ?? (() => []);
  const comments = ref<Record<string, ReviewComment[]>>({});
  const sessionComments = computed(() => comments.value[selectedId.value ?? ""] ?? []);
  const openComments = computed(() => sessionComments.value.filter((c) => c.status === "open"));
  const proposedComments = computed(() => sessionComments.value.filter((c) => c.status === "proposed"));
  const onSelected = (m: (session: string) => ClientMessage) => {
    if (selectedId.value) send(m(selectedId.value));
  };
  const addComment = (c: { path: string; side: "old" | "new"; line: number; lineText: string; text: string; turn?: number }) => onSelected((session) => ({ t: "comment_add", session, ...c }));
  const removeComment = (id: string) => onSelected((session) => ({ t: "comment_delete", session, id }));
  const setCommentStatus = (id: string, status: "open" | "resolved") => onSelected((session) => ({ t: "comment_status", session, id, status }));
  /** Another agent reads this session's diff and proposes review comments; a person accepts or dismisses each one. */
  const startReview = (agent?: string, model?: string) => onSelected((session) => ({ t: "review_start", session, agent: agent || undefined, model: model || undefined }));
  /** The daemon builds the prompt from the stored open comments and marks them "sent" once the agent accepts it. */
  const sendReview = (general: string) => onSelected((session) => ({ t: "review_send", session, general: general.trim() || undefined }));
  /** The server's `comments` message for a session. */
  const setComments = (session: string, list: ReviewComment[]) => {
    comments.value[session] = list;
  };

  const setReviewScope = (s: { scope: ReviewScope; seq?: number }) => {
    if (selectedId.value) scopes.value[selectedId.value] = s;
  };
  /** The Review is on screen: what it shows becomes the session's choice, so reading a turn does not move it elsewhere. */
  const pinReviewScope = () => {
    if (selectedId.value && !scopes.value[selectedId.value]) scopes.value[selectedId.value] = { ...defaultReviewTarget.value };
  };
  /** The turns of the selected session this person read (turn-by-turn review), from its log: per person, the same on every device. */
  const seenTurns = computed(() => (me.value ? foldTurnsSeen(events[selectedId.value ?? ""] ?? [], me.value.id) : new Set<number>()));
  /** Turns written before this time count as read (the daemon's `me` message). */
  const turnsSeenFrom = ref(0);
  const markTurnsSeen = (seqs: number[], seen: boolean) => {
    if (seqs.length) onSelected((session) => ({ t: "turns_seen", session, seqs, seen }));
  };
  /** The selected session's turns this person has to read, in order. */
  const unseenTurns = computed(() => unseenOf(turns(), seenTurns.value, turnsSeenFrom.value));
  /**
   * What the Review view shows, per session; `seq` is the turn's log entry (none: the last one). Without a choice for the
   * session: its first turn not read yet, then its last turn, then what the default branch lacks (`defaultTarget`).
   */
  const scopes = ref<Record<string, { scope: ReviewScope; seq?: number }>>({});
  const defaultReviewTarget = computed(() => defaultTarget(turns(), seenTurns.value, turnsSeenFrom.value));
  const reviewScope = computed<{ scope: ReviewScope; seq?: number }>(() => scopes.value[selectedId.value ?? ""] ?? defaultReviewTarget.value);
  /** What the Review was left on in the selected session, if it was opened there. */
  const reviewLeft = computed(() => scopes.value[selectedId.value ?? ""]);
  return { reviewLeft, seenTurns, turnsSeenFrom, markTurnsSeen, unseenTurns, defaultReviewTarget, pinReviewScope, reviewScope, setReviewScope, comments, sessionComments, openComments, proposedComments, addComment, removeComment, setCommentStatus, startReview, sendReview, setComments };
}
