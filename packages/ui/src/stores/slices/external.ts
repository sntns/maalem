import type { AgentSummary, ClientMessage, ExternalConversation, ExternalSession, FolderChanges, KeptSession, WorkspaceInfo } from "@maalem/protocol";
import { computed, ref, watch, type Ref } from "vue";
import { t } from "@/i18n";
import type { createRpc } from "@/lib/rpc";

/** The sessions agents kept outside Maalem (admins): listing, following, copying them in and giving them back. */
export function createExternal(d: {
  send: (m: ClientMessage) => void;
  rpc: ReturnType<typeof createRpc>;
  connected: Ref<boolean>;
  isAdmin: Ref<boolean>;
  agents: Ref<AgentSummary[]>;
  workspace: Ref<WorkspaceInfo | undefined>;
  showView: (v: { kind: "external"; agent: string; id?: string; resume?: boolean }) => void;
}) {
  const { send, rpc, connected, isAdmin, agents, workspace } = d;
  /** Sessions an agent kept on the daemon's machine, by agent id. */
  const externalSessions = ref<Record<string, { sessions: ExternalSession[]; error?: string; loading: boolean }>>({});
  /** Whose kept sessions the history page shows (any agent with `hasHistory`). */
  const pickedHistoryAgent = ref("");
  const withHistory = computed(() => agents.value.filter((a) => a.hasHistory));
  const historyAgent = computed({ get: () => withHistory.value.find((a) => a.id === pickedHistoryAgent.value)?.id ?? withHistory.value[0]?.id ?? "", set: (v) => (pickedHistoryAgent.value = v) });
  /** Sessions run outside Maalem lately, for the session menu (admin only). */
  const recentByAgent = ref<Record<string, ExternalSession[]>>({});
  const recentExternal = computed(() => withHistory.value.flatMap((a) => (recentByAgent.value[a.id] ?? []).map((s) => ({ ...s, agent: a.id }))).sort((a, b) => b.updatedAt - a.updatedAt));
  const loadRecent = () => { if (isAdmin.value) for (const a of withHistory.value) send({ t: "history_list", agent: a.id, recentMs: 7 * 86_400_000 }); };
  /** `resume`: with the form to go on with it here already open. */
  const showExternal = (agent: string, id?: string, resume = false) => { d.showView({ kind: "external", agent, ...(id ? { id } : {}), ...(resume ? { resume } : {}) }); };
  /** Copies Maalem holds of sessions run outside it (admins only), and how far the copying is. */
  const kept = ref<KeptSession[]>([]);
  const keeping = ref<{ done: number; total: number }>();
  const wsKept = computed(() => kept.value.filter((k) => !k.maalemSession && (k.workspaceId ? k.workspaceId === workspace.value?.id : !!k.repoId && !!workspace.value?.repoIds.includes(k.repoId))));
  /** Copies them into Maalem; nothing is started. Settles once all the copies are made (`keeping` tells how far it is). */
  type Done = { failed: { id: string; error: string }[]; error?: string; command?: string };
  const copying = new Set<string>();
  async function copied(send: (ref: string) => void, ms: number): Promise<Done> {
    if (!connected.value) return { failed: [], error: t("recover.cut") };
    const ref = rpc.id("k");
    copying.add(ref);
    try {
      return await rpc.expect<Done>(ref, ms, { failed: [], error: t("folders.expired") }, () => send(ref));
    } finally {
      copying.delete(ref);
    }
  }
  async function recover(agent: string, items: { id: string; workspaceId?: string | undefined }[]): Promise<Done> {
    const failed: Done["failed"] = [];
    for (let i = 0; i < items.length; i += 500) {
      const r = await copied((ref) => send({ t: "history_keep", ref, agent, items: items.slice(i, i + 500).map((x) => ({ id: x.id, ...(x.workspaceId ? { workspaceId: x.workspaceId } : {}) })) }), 3_600_000);
      failed.push(...r.failed);
      if (r.error) return { failed, error: r.error };
    }
    if (externalSessions.value[agent]) loadHistory(agent);
    return { failed };
  }
  const forgetKept = (agent: string, ids: string[]) => send({ t: "history_unkeep", agent, ids });
  const restoreKept = (agent: string, id: string) => copied((ref) => send({ t: "history_restore", ref, agent, id }), 300_000);
  const openExternal = (agent: string, id: string, cursor?: string, all?: boolean) => {
    const ref = rpc.id("x");
    return rpc.expect<{ view?: ExternalConversation; error?: string }>(ref, 30_000, { error: t("folders.expired") }, () => send({ t: "history_open", ref, agent, id, ...(cursor ? { cursor } : {}), ...(all ? { all } : {}) }));
  };
  const folderChanges = (workspaceId: string, agent: string, external?: string) => {
    const ref = rpc.id("f");
    return rpc.expect<{ folders: FolderChanges[]; error?: string }>(ref, 60_000, { folders: [], error: t("folders.expired") }, () => send({ t: "folder_changes", ref, workspaceId, agent: agent || undefined, ...(external ? { external } : {}) }));
  };
  const folderDiff = (workspaceId: string, agent: string, external: string | undefined, folder: string, path: string, uncommitted = false) => {
    const ref = rpc.id("d");
    return rpc.expect<{ diff: string; content?: string; error?: string }>(ref, 30_000, { diff: "", error: t("folders.expired") }, () => send({ t: "folder_diff", ref, workspaceId, agent: agent || undefined, folder, path, ...(uncommitted ? { uncommitted } : {}), ...(external ? { external } : {}) }));
  };
  function loadHistory(agent: string = historyAgent.value) {
    if (!agent) return;
    externalSessions.value = { ...externalSessions.value, [agent]: { sessions: externalSessions.value[agent]?.sessions ?? [], loading: true } };
    send({ t: "history_list", agent }); // no connection: asked again when it is back, for each agent listed here
  }
  watch(connected, (on) => {
    if (on) {
      if (isAdmin.value) for (const a of Object.keys(externalSessions.value)) loadHistory(a);
      return;
    }
    // what was asked may never have arrived, and its answer went to the old socket
    for (const ref of copying) rpc.answer(ref, { failed: [], error: t("recover.cut") }); // the daemon goes on by itself
    keeping.value = undefined;
    externalSessions.value = Object.fromEntries(Object.entries(externalSessions.value).map(([k, v]) => [k, { ...v, loading: false }]));
  });
  /** The server's `history` message. */
  function setHistory(m: { agent: string; sessions: ExternalSession[]; error?: string; recent?: boolean }) {
    if (m.recent) recentByAgent.value = { ...recentByAgent.value, [m.agent]: m.sessions };
    else externalSessions.value = { ...externalSessions.value, [m.agent]: { sessions: m.sessions, ...(m.error ? { error: m.error } : {}), loading: false } };
  }
  return { externalSessions, setHistory, withHistory, historyAgent, loadHistory, recentExternal, loadRecent, showExternal, kept, keeping, wsKept, recover, forgetKept, restoreKept, openExternal, folderChanges, folderDiff };
}
