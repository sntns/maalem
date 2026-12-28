import type { CiRepo, CiRun, ClientMessage } from "@maalem/protocol";
import { computed, ref, type Ref } from "vue";
import { t } from "@/i18n";
import type { CiTarget } from "@/lib/ci";
import type { createRpc } from "@/lib/rpc";

/** What the forges run on the workspace's repositories. Kept only while the page is there: the forge has it. */
export function createCi(d: { send: (m: ClientMessage) => void; rpc: ReturnType<typeof createRpc>; workspaceId: Ref<string | null | undefined> }) {
  const { send, rpc, workspaceId } = d;
  const lists = ref<Record<string, CiRepo[]>>({});
  /** Undefined until the daemon has answered for this workspace. */
  const ciRepos = computed(() => lists.value[workspaceId.value ?? ""]);
  async function loadCi(): Promise<void> {
    const w = workspaceId.value;
    if (!w) return;
    const id = rpc.id("ci");
    const list = await rpc.expect<CiRepo[] | undefined>(id, 60_000, undefined, () => send({ t: "ci_list", id, workspaceId: w }));
    if (list) lists.value = { ...lists.value, [w]: list };
  }
  type RunOut = { run?: CiRun; error?: string };
  const ciRun = (target: CiTarget) => {
    const id = rpc.id("ci");
    return rpc.expect<RunOut>(id, 60_000, { error: t("ci.noAnswer") }, () => send({ t: "ci_run", id, ...target }));
  };
  const rerunCi = (target: CiTarget) => {
    const id = rpc.id("ci");
    return rpc.expect<RunOut>(id, 60_000, { error: t("ci.noAnswer") }, () => send({ t: "ci_rerun", id, ...target }));
  };
  const ciLog = (target: CiTarget, job: string, step?: string) => {
    const id = rpc.id("ci");
    return rpc.expect<{ text?: string; error?: string }>(id, 90_000, { error: t("ci.noAnswer") }, () => send({ t: "ci_log", id, job, ...(step !== undefined ? { step } : {}), ...target }));
  };
  return { ciRepos, loadCi, ciRun, rerunCi, ciLog };
}
