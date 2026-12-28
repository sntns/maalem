/**
 * What goes over the wire for an event. Tool results can carry screenshots as base64 (a few hundred KB each, often
 * three copies in one event): the UI never shows them, and replaying them made opening a long session take minutes.
 * The stored event is untouched; only big base64 strings are blanked in the copy sent to pages.
 */
const BIG = 20_000;
const BASE64 = /^[A-Za-z0-9+/=]+$/;

export function slimValue(v: unknown): unknown {
  if (typeof v === "string") return v.length > BIG && BASE64.test(v) ? "" : v;
  if (Array.isArray(v)) {
    let changed = false;
    const out = v.map((x) => {
      const y = slimValue(x);
      if (y !== x) changed = true;
      return y;
    });
    return changed ? out : v;
  }
  if (v && typeof v === "object") {
    let out: Record<string, unknown> | undefined;
    for (const [k, x] of Object.entries(v)) {
      const y = slimValue(x);
      if (y !== x) (out ??= { ...(v as Record<string, unknown>) })[k] = y;
    }
    return out ?? v;
  }
  return v;
}

/** `_meta` is the agent's own (Claude's repeats there the whole result of each command): the page reads short facts in it, never a long text. */
const META_BIG = 2_000;
function shortMeta(v: unknown): unknown {
  if (typeof v === "string") return v.length > META_BIG ? "" : v;
  if (Array.isArray(v)) return v.map(shortMeta);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shortMeta(x)]));
  return v;
}

export const slimEvent = <T extends { data: unknown }>(ev: T): T => {
  const data = slimValue(ev.data);
  const meta = (data as { _meta?: unknown } | null | undefined)?._meta;
  if (meta && JSON.stringify(meta).length > META_BIG) return { ...ev, data: { ...(data as object), _meta: shortMeta(meta) } };
  return data === ev.data ? ev : { ...ev, data };
};
