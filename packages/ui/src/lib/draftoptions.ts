import { parseOptions, type ConfigOption } from "./sessionmeta";

/**
 * The options a session offers before its agent runs (pure, tested). An agent only lists its models, efforts and switches once it runs,
 * so a new session shows what the same agent offered when one of its sessions was made, with the values it started with (not what that
 * session was switched to later); the permission mode starts from the setting `sessions.defaultMode`.
 */
export type OptionValue = string | boolean;

/** The options kept per agent (localStorage), read back defensively: a corrupt or foreign value gives nothing, a malformed entry is dropped. */
export function parseKnown(json: string | null): Record<string, ConfigOption[]> {
  let raw: unknown;
  try {
    raw = JSON.parse(json ?? "{}");
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, ConfigOption[]> = {};
  for (const [agent, list] of Object.entries(raw)) {
    const o = parseOptions(list);
    if (o?.length) out[agent] = o;
  }
  return out;
}

/**
 * The options a new session starts with: `known` (the agent's own starting values), else none but the mode. The mode is `defaultMode` when
 * the agent offers it (else its `default`, else its first), or, for an agent never seen, a mode option made of `modes` (the core list).
 */
export function draftOptions(known: ConfigOption[] | undefined, modes: { value: string; label: string }[], defaultMode: string): ConfigOption[] {
  const list = (known ?? []).map((o) => ({ ...o }));
  const mode = list.find((o) => o.id === "mode");
  if (mode) {
    const has = (v: string) => mode.options.some((c) => c.value === v);
    mode.currentValue = has(defaultMode) ? defaultMode : has("default") ? "default" : (mode.options[0]?.value ?? defaultMode);
    return list;
  }
  if (!modes.length) return list;
  return [...list, { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: modes.some((m) => m.value === defaultMode) ? defaultMode : modes[0]!.value, options: modes.map((m) => ({ value: m.value, name: m.label })) }];
}

/**
 * What the `create` request carries: only what the person changed in the draft. The rest is the agent's own start (and, for the mode, the
 * daemon applies the default itself: a member must not be refused for the default an admin chose).
 */
export function optionsToSend(base: ConfigOption[], chosen: Record<string, OptionValue>): Record<string, OptionValue> {
  const out: Record<string, OptionValue> = {};
  for (const o of base) if (o.id in chosen && chosen[o.id] !== o.currentValue) out[o.id] = chosen[o.id]!;
  return out;
}
