import type { SettingDef, SettingValue } from "@maalem/protocol";
import { useI18n } from "vue-i18n";
import { useMaalem } from "@/stores/maalem";

/**
 * The words of a setting. The registry carries French text as its default (an extension's own included); the messages
 * `settingDefs.<key>.*` and `settingCategories.<slug>` translate it.
 */
const CATEGORY_SLUG: Record<string, string> = { Apparence: "appearance", Sessions: "sessions", Revue: "review", Coordination: "coordination", "Vérifications": "checks", Budgets: "budgets", "Sécurité": "security", "Mises à jour": "updates", "Aperçu": "preview" };

export function useSettingText() {
  const { t, te } = useI18n();
  const store = useMaalem();
  const tr = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
  const label = (d: SettingDef) => tr(`settingDefs.${d.key}.label`, d.label);
  const description = (d: SettingDef) => tr(`settingDefs.${d.key}.description`, d.description);
  const details = (d: SettingDef) => tr(`settingDefs.${d.key}.details`, d.details ?? "") || undefined;
  const option = (d: SettingDef, o: { value: string; label: string }) => tr(`settingDefs.${d.key}.options.${o.value}`, o.label);
  const category = (c: string) => (CATEGORY_SLUG[c] ? tr(`settingCategories.${CATEGORY_SLUG[c]}`, c) : c);
  /** A value as words: its option's label, an agent's name, on or off. */
  function value(d: SettingDef, v: SettingValue): string {
    if (d.type === "boolean") return v ? t("settingsView.on") : t("settingsView.off");
    if (d.type === "enum") {
      const o = d.options.find((x) => x.value === v);
      return o ? option(d, o) : String(v);
    }
    if (d.key === "sessions.defaultAgent") return store.agents.find((a) => a.id === v)?.label ?? String(v);
    if (d.key === "preview.tabs") return v === "" ? t("page.all") : String(v);
    if (v === "" || (v === 0 && d.key.startsWith("budget."))) return t("page.none");
    return d.type === "number" && d.unit ? `${v} ${d.unit}` : String(v);
  }
  /** Everything a search looks in. */
  const words = (d: SettingDef) => [label(d), d.key, description(d), details(d) ?? "", category(d.category), ...(d.type === "enum" ? d.options.map((o) => option(d, o)) : [])].join(" ").toLowerCase();
  return { label, description, details, option, category, value, words };
}
