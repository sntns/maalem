import { Laptop, LockOpen, TriangleAlert, WifiOff } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useMaalem } from "@/stores/maalem";
import { routeState } from "./route";

const LOOK = {
  ok: { icon: Laptop, tone: "" },
  connecting: { icon: Laptop, tone: "" },
  slow: { icon: TriangleAlert, tone: "text-amber-600 dark:text-amber-400" },
  insecure: { icon: LockOpen, tone: "text-amber-600 dark:text-amber-400" },
  down: { icon: WifiOff, tone: "text-red-600 dark:text-red-400" },
};

/** The connection to the daemon on screen, ready to show by the workspace menu. Quiet unless the person should know something. */
export function useRoute() {
  const { t } = useI18n();
  const store = useMaalem();
  const state = computed(() => routeState({ route: store.route, connected: store.connected, health: store.linkHealth.state }));
  /** Worth an icon on the page: only what nothing else says (a late or lost connection has its own line, LinkNotice.vue). */
  const alert = computed(() => state.value === "insecure");
  const tone = computed(() => LOOK[state.value].tone);
  const icon = computed(() => LOOK[state.value].icon);
  /** The state in a word or two, for a menu line, and in a sentence; both empty when there is nothing to say. */
  const label = computed(() => (state.value === "ok" ? "" : t(`reach.short.${state.value}`)));
  const message = computed(() => (state.value === "ok" ? "" : t(`reach.says.${state.value}`)));
  /** For troubleshooting: the path, its protection, what each end uses. */
  const detail = computed(() => {
    const r = store.route;
    const name = store.remoteName;
    if (!r) return t("reach.short.connecting");
    const how = r.via === "turn" ? t("reach.tipTurn", { name }) : r.via === "frames" ? t("reach.tipFrames", { name }) : r.kind === "lan" ? t("reach.tipLan", { name }) : t("reach.tipInternet", { name });
    const secure = r.via === "http" ? (r.secure ? t("reach.tipSecure") : t("reach.tipInsecure")) : r.via === "direct" ? t("reach.tipDirect") : "";
    const c = r.candidates;
    const paths = c ? t("reach.tipCandidates", { local: t(`reach.cand.${c.local}`, c.local), remote: t(`reach.cand.${c.remote}`, c.remote), protocol: (c.protocol ?? "?").toUpperCase() }) : "";
    return [how, secure, paths].filter(Boolean).join("\n");
  });
  return { alert, label, message, tone, icon, detail };
}
