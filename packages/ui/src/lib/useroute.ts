import { Globe, House, Waypoints } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useMaalem } from "@/stores/maalem";

/** How the daemon on screen is reached, ready to show: the status bar on a desktop, the workspace menu on a phone. */
export function useRoute() {
  const { t } = useI18n();
  const store = useMaalem();
  const route = computed(() => store.route);
  const kind = computed(() => route.value?.kind);
  const up = computed(() => store.connected);
  const label = computed(() => {
    if (!up.value) return t("statusBar.reconnecting");
    if (!route.value) return t("statusBar.connecting");
    if (store.linkHealth.state === "slow") return t("statusBar.slow", { seconds: store.linkHealth.seconds });
    const base = t(`statusBar.${route.value.kind}`);
    return route.value.via === "turn" ? `${base} · ${t("statusBar.viaTurn")}` : route.value.via === "frames" ? `${base} · ${t("statusBar.viaFrames")}` : base;
  });
  const tone = computed(() => (!up.value ? "text-muted-foreground" : store.linkHealth.state === "slow" ? "text-amber-600 dark:text-amber-400" : kind.value === "lan" ? "text-emerald-600 dark:text-emerald-400" : kind.value === "relay" ? "text-amber-600 dark:text-amber-400" : "text-sky-600 dark:text-sky-400"));
  const icon = computed(() => (kind.value === "lan" ? House : kind.value === "relay" ? Waypoints : Globe));
  /** The long explanation: the path, its protection, what each end uses. */
  const detail = computed(() => {
    const r = route.value;
    const name = store.remoteName;
    if (!r) return t("statusBar.connecting");
    const how = r.via === "turn" ? t("statusBar.tipTurn", { name }) : r.via === "frames" ? t("statusBar.tipFrames", { name }) : r.kind === "lan" ? t("statusBar.tipLan", { name }) : t("statusBar.tipInternet", { name });
    const secure = r.via === "http" ? (r.secure ? t("statusBar.tipSecure") : t("statusBar.tipInsecure")) : r.via === "direct" ? t("statusBar.tipDirect") : "";
    const c = r.candidates;
    const paths = c ? t("statusBar.tipCandidates", { local: t(`statusBar.cand.${c.local}`, c.local), remote: t(`statusBar.cand.${c.remote}`, c.remote), protocol: (c.protocol ?? "?").toUpperCase() }) : "";
    return [how, secure, paths, up.value ? "" : t("statusBar.tipDown")].filter(Boolean).join("\n");
  });
  return { route, label, tone, icon, detail };
}
