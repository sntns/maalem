/**
 * What the Review asks the daemon for, and when (pure of Vue, tested). The view says what it wants (`want`), that the
 * session's diff moved (`moved`), and whether it is on screen (`activate` / `deactivate`); the loader asks, keeps and
 * shows. Rules:
 * - an `immutable` key (a turn: two kept trees) is asked once and kept, up to `max` of them;
 * - an answer is shown only if its key is still the one wanted, whatever came in between;
 * - the same key is never asked twice at once; a move while it is on its way asks again when it comes back;
 * - off screen nothing is asked: what was wanted or moved meanwhile is asked when it comes back, as is a failed answer;
 * - a failed answer (`error`) is shown but never kept.
 */
export function createDiffLoader<T extends { error?: string }>(o: {
  fetch: (key: string) => Promise<T>;
  immutable: (key: string) => boolean;
  show: (key: string, answer: T | null) => void;
  max?: number;
}) {
  const max = o.max ?? 50;
  const kept = new Map<string, T>();
  const onTheWay = new Map<string, { again: boolean }>();
  let wanted: string | null = null;
  let active = true;
  let dirty = false;
  let shown: { key: string; failed: boolean } | null = null;

  const display = (key: string, a: T) => {
    shown = { key, failed: !!a.error };
    o.show(key, a);
  };

  function ask(key: string) {
    if (onTheWay.has(key)) return;
    const flight = { again: false };
    onTheWay.set(key, flight);
    void o.fetch(key).then((a) => {
      onTheWay.delete(key);
      if (!a.error && o.immutable(key)) {
        kept.delete(key);
        kept.set(key, a);
        if (kept.size > max) kept.delete(kept.keys().next().value!);
      }
      if (wanted !== key) return;
      display(key, a);
      if (flight.again && active) ask(key);
    });
  }

  function want(key: string | null) {
    wanted = key;
    if (key === null) {
      shown = null;
      return o.show("", null);
    }
    const k = kept.get(key);
    if (k) return display(key, k);
    if (!active) return void (dirty = true);
    ask(key);
  }

  function moved() {
    if (wanted === null || o.immutable(wanted)) return;
    if (!active) return void (dirty = true);
    const flight = onTheWay.get(wanted);
    if (flight) flight.again = true;
    else ask(wanted);
  }

  function activate() {
    active = true;
    if (wanted === null) return;
    if (dirty || !shown || shown.key !== wanted || shown.failed) {
      dirty = false;
      want(wanted);
    }
  }

  return { want, moved, activate, deactivate: () => void (active = false) };
}
