import type { PreviewState, SessionEvent } from "@maalem/protocol";

/** The panel names the agent's `preview` tool takes, and the key of each in the UI. */
export const PANEL_KEYS: Record<string, string> = {
  services: "services",
  web: "web",
  api: "api",
  artifacts: "artifacts",
  android: "ext:android:android",
  qemu: "ext:vm:vm",
  terminal: "ext:terminal:terminal",
};

/** What the agent asked for, the latest request on each panel winning. */
export function agentPanels(events: readonly SessionEvent[]): { shown: Set<string>; hidden: Set<string>; web?: string; api?: string } {
  const shown = new Set<string>();
  const hidden = new Set<string>();
  const urls: { web?: string; api?: string } = {};
  for (const e of events) {
    if (e.kind !== "preview") continue;
    const { panel, action, url } = e.data as { panel: string; action: "show" | "hide"; url?: string };
    (action === "show" ? shown : hidden).add(panel);
    (action === "show" ? hidden : shown).delete(panel);
    if (action === "show" && url && (panel === "web" || panel === "api")) urls[panel] = url;
  }
  return { shown, hidden, ...urls };
}

/** `relevant`: the panels something on this machine can tell about; `serving`: the session has a port or a container; `running`: how many of them run. */
export function previewState(events: readonly SessionEvent[], serving: boolean, relevant: ReadonlyMap<string, boolean>, running = 0): PreviewState {
  const asked = agentPanels(events);
  const idle = [...(serving ? [] : ["services", "web", "api"]), ...[...relevant].filter(([, r]) => !r).map(([k]) => k)];
  const hidden = new Set([...idle.filter((k) => !asked.shown.has(k)), ...asked.hidden]);
  // a panel nothing can tell about (the terminal) is not in it: it waits in the menu
  const useful = [...(serving ? ["services", "web", "api"] : []), ...[...relevant].filter(([, r]) => r).map(([k]) => k)].filter((k) => !asked.hidden.has(k));
  return { hidden: [...hidden], shown: [...asked.shown], useful, running, ...(asked.web ? { web: asked.web } : {}), ...(asked.api ? { api: asked.api } : {}) };
}
