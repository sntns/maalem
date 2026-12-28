/**
 * Which session the window shows (pure, tested; `stores/maalem.ts` holds the refs). `drafting`: a new session is being written
 * (`NewSessionView.vue`), so none is selected and none may be picked for the person. `wanted`: the session of the last visit, taken once
 * the list has it.
 */
export interface Selection {
  selectedId: string | null;
  drafting: boolean;
  wanted?: string | undefined;
}

/** The list of the workspace's sessions changed: keep the selection when it is still there, else take the first (reviewers last). */
export function keepSelected(s: Selection, mine: { id: string; reviewOf?: string | undefined }[]): Selection {
  let { selectedId, wanted } = s;
  if (wanted && mine.length) {
    if (mine.some((x) => x.id === wanted)) selectedId = wanted;
    wanted = undefined;
  }
  if (s.drafting) return { selectedId, drafting: true, wanted };
  if (!selectedId || !mine.some((x) => x.id === selectedId)) selectedId = (mine.find((x) => !x.reviewOf) ?? mine[0])?.id ?? null;
  return { selectedId, drafting: false, wanted };
}

/** "New session": nothing selected until one is picked or started. */
export const startDraft = (): Selection => ({ selectedId: null, drafting: true, wanted: undefined });

/** A session is picked (or the one just started is opened): the draft ends. */
export const pick = (id: string): Selection => ({ selectedId: id, drafting: false, wanted: undefined });
