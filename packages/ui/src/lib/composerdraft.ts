import { reactive } from "vue";
import { toast } from "vue-sonner";
import { t } from "@/i18n";
import type { Paste } from "@/lib/pastefold";

/**
 * What is written in the composer belongs to one session: switching sessions shows each one's own text, and it survives a reload or the
 * phone app being killed (localStorage, one entry per session; the new-session view has its own key per task). Sending clears it.
 */
export interface ComposerDraft {
  text: string;
  pastes: Paste[];
  /** The workspace of the session the draft belongs to: its drafts are dropped once that workspace's session list no longer has it. */
  ws?: string;
}

const PREFIX = "maalem.composer.";
/** The key of a running session's draft, and of a session being written (`NewSessionView`, by task, "" = none). */
export const sessionDraftKey = (sessionId: string) => sessionId;
export const newSessionDraftKey = (taskId: string) => `new:${taskId}`;
/** The task of a session being written ("" = none), undefined for a running one. */
export const newSessionTask = (key: string) => (isNewSessionKey(key) ? key.slice(4) : undefined);
const isNewSessionKey = (key: string) => key.startsWith("new:");

/**
 * A paste larger than this is not written to storage (a few of them would fill the browser's quota and push the other drafts out): it
 * stays in the page's memory and is sent with the message, but a reload loses it. The person is told when they paste it.
 */
export const PASTE_STORE_MAX = 1_000_000;
export const storable = (p: Paste) => p.text.length <= PASTE_STORE_MAX;

/** A stored draft, or nothing when it is missing or not one (storage written by another version, or by hand). */
export function parseDraft(raw: string | null): ComposerDraft | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as { text?: unknown; pastes?: unknown; ws?: unknown };
    if (typeof v?.text !== "string" || !v.text.trim()) return undefined; // blanks stored by an older version made the field tall for nothing
    const pastes = (Array.isArray(v.pastes) ? v.pastes : []).filter(
      (p): p is Paste => !!p && typeof p === "object" && typeof (p as Paste).id === "number" && typeof (p as Paste).token === "string" && typeof (p as Paste).text === "string",
    );
    return { text: v.text, pastes, ...(typeof v.ws === "string" ? { ws: v.ws } : {}) };
  } catch {
    return undefined;
  }
}

/** What to store: nothing for an empty or blank draft (the entry goes), else the text and the storable pastes it still holds. */
export function serializeDraft(d: ComposerDraft): string | null {
  if (!d.text.trim()) return null;
  return JSON.stringify({ text: d.text, pastes: d.pastes.filter((p) => d.text.includes(p.token) && storable(p)), ...(d.ws ? { ws: d.ws } : {}) });
}

/** The stored drafts to drop: sessions of workspace `ws` that its session list no longer has. New-session drafts are never dropped. */
export function staleDraftKeys(stored: readonly (readonly [key: string, raw: string | null])[], ws: string, known: ReadonlySet<string>): string[] {
  return stored.filter(([k, raw]) => !isNewSessionKey(k) && !known.has(k) && parseDraft(raw)?.ws === ws).map(([k]) => k);
}

/**
 * The workspace a session list is complete for: the one all its sessions share. Undefined for an empty list or a mixed one, where
 * nothing is pruned (a list of the workspace left a moment ago, arriving late, must not drop the drafts of the one now shown).
 */
export function listWorkspace(list: readonly { workspaceId?: string }[]): string | undefined {
  const ws = list[0]?.workspaceId;
  return ws && list.every((s) => s.workspaceId === ws) ? ws : undefined;
}

// One reactive draft per key, made once: a plain map, so reading a draft in a computed never writes reactive state.
const drafts = new Map<string, ComposerDraft>();

/** The draft kept under `key`, read from storage the first time. The same object for the page's life: edit it in place. */
export function composerDraft(key: string): ComposerDraft {
  let d = drafts.get(key);
  if (!d) {
    let stored: ComposerDraft | undefined;
    try {
      stored = parseDraft(localStorage.getItem(PREFIX + key));
    } catch {
      /* storage refused: the draft lives as long as the page */
    }
    d = reactive(stored ?? { text: "", pastes: [] });
    drafts.set(key, d);
  }
  return d;
}

let warned = false;
function write(key: string) {
  const d = drafts.get(key);
  if (!d) return;
  try {
    const v = serializeDraft(d);
    if (v === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, v);
  } catch {
    // storage full or refused: an older copy must not come back after a reload, so it goes; the draft stays in the page
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      /* storage refused altogether */
    }
    if (!warned) {
      warned = true;
      toast.warning(t("composer.draftNotStored"));
    }
  }
}

// Writes wait a moment (a pasted log is not rewritten on every key) and all go when the page is hidden or left.
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
export function flushDrafts() {
  clearTimeout(timer);
  timer = undefined;
  for (const k of dirty) write(k);
  dirty.clear();
}
if (typeof window !== "undefined" && typeof document !== "undefined") {
  window.addEventListener("pagehide", flushDrafts);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushDrafts());
}
/** Stores the draft under `key` soon (at once when `now`); an empty draft removes its entry. */
export function storeDraft(key: string, now = false) {
  dirty.add(key);
  if (now) flushDrafts();
  else timer ??= setTimeout(flushDrafts, 300);
}

/**
 * Takes the draft out as the message goes, at once and in storage too: whatever comes next (the new session's page replacing the
 * composer, a reload) must not bring back what was sent. Returns it, for `putDraft` if the message could not go.
 */
export function takeDraft(key: string): ComposerDraft {
  const d = composerDraft(key);
  const taken: ComposerDraft = { text: d.text, pastes: [...d.pastes], ...(d.ws ? { ws: d.ws } : {}) };
  d.text = "";
  d.pastes = [];
  storeDraft(key, true);
  return taken;
}
/** Puts a draft back (the message it held could not go), in memory and in storage. */
export function putDraft(key: string, taken: ComposerDraft) {
  const d = composerDraft(key);
  d.text = taken.text;
  d.pastes = taken.pastes;
  if (taken.ws) d.ws = taken.ws;
  storeDraft(key, true);
}

/** Drops the stored drafts of sessions that workspace `ws` no longer has (its session list is complete). */
export function pruneDrafts(ws: string, known: ReadonlySet<string>) {
  try {
    const stored: [string, string | null][] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) stored.push([k.slice(PREFIX.length), localStorage.getItem(k)]);
    }
    for (const k of staleDraftKeys(stored, ws, known)) {
      localStorage.removeItem(PREFIX + k);
      drafts.delete(k);
    }
  } catch {
    /* storage refused: nothing stored to drop */
  }
}
