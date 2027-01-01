/**
 * Settings, VS Code style: a registry of typed settings, each set at up to three scopes.
 *
 *   default  <  application (the daemon, set by admins)  <  user (each person)  <  workspace (the project, set by admins)
 *
 * A setting only takes values from the scopes it declares (`scopes`): the zoom is personal, an update channel
 * belongs to the installation, and so on. Extensions add their own settings, prefixed with their id.
 */
import { DEFAULT_AGENT } from "./ids.js";

export type SettingScope = "application" | "user" | "workspace";
export type SettingValue = boolean | number | string;
export type SettingValues = Record<string, SettingValue>;

interface Base {
  /** `<area>.<name>`; an extension's settings start with its id. */
  key: string;
  label: string;
  /** One short sentence: it stands under the label. */
  description: string;
  /** What one should know before changing it (safety, limits, what each choice does): shown when asked. */
  details?: string;
  /** Groups settings in the page. */
  category: string;
  scopes: SettingScope[];
}
export type SettingDef = Base &
  (
    | { type: "boolean"; default: boolean }
    | { type: "number"; default: number; min: number; max: number; step?: number; /** Written after the number. */ unit?: string }
    | { type: "string"; default: string; maxLength?: number }
    | { type: "enum"; default: string; options: { value: string; label: string }[] }
  );

/** The settings of the core. Extensions declare theirs in their daemon half (`settings`). */
export const CORE_SETTINGS: SettingDef[] = [
  { key: "ui.theme", label: "Thème", description: "Sombre, clair, ou comme le système.", category: "Apparence", scopes: ["user"], type: "enum", default: "dark", options: [{ value: "dark", label: "Sombre" }, { value: "light", label: "Clair" }, { value: "system", label: "Système" }] },
  { key: "ui.zoom", label: "Zoom", description: "Taille du texte et des espaces.", category: "Apparence", scopes: ["user"], type: "number", default: 100, min: 70, max: 160, step: 5, unit: "%" },
  { key: "ui.codeFontFamily", label: "Police du code", description: "Une police à chasse fixe installée sur votre machine.", category: "Apparence", scopes: ["user"], type: "string", default: "", maxLength: 100 },
  { key: "ui.language", label: "Langue", description: "Menus et messages.", category: "Apparence", scopes: ["user"], type: "enum", default: "en", options: [{ value: "auto", label: "Automatique" }, { value: "fr", label: "Français" }, { value: "en", label: "English" }] },
  { key: "ui.notifications", label: "Notifications", description: "Quand une session vous attend, échoue ou termine un tour.", details: "Seulement si vous n'êtes pas en train de regarder la session. Le navigateur ou l'application demande l'autorisation la première fois.", category: "Apparence", scopes: ["user"], type: "boolean", default: false },
  { key: "sessions.resumeOnStart", label: "Reprendre au démarrage", description: "Relance les sessions actives quand Maalem redémarre.", details: "Au plus 8 sessions, les plus récentes. Les autres restent suspendues jusqu'au prochain message.", category: "Sessions", scopes: ["workspace"], type: "boolean", default: true },
  { key: "sessions.defaultAgent", label: "Agent", description: "Celui qui est proposé au départ.", category: "Sessions", scopes: ["application", "user", "workspace"], type: "string", default: DEFAULT_AGENT, maxLength: 60 },
  { key: "sessions.defaultMode", label: "Mode", description: "Ce qu'une nouvelle session peut faire sans demander.", details: "Le mode dans lequel démarre une session ; on peut le changer ensuite dans la session, et une session dont le mode a déjà été choisi le garde. Les modes qui agissent sans demander engagent tous les membres : seul un admin règle ceci.", category: "Sessions", scopes: ["application", "workspace"], type: "enum", default: "default", options: [{ value: "default", label: "Manuel (demander)" }, { value: "acceptEdits", label: "Accepter les modifications" }, { value: "plan", label: "Plan" }, { value: "auto", label: "Auto" }, { value: "bypassPermissions", label: "Tout autoriser" }] },
  { key: "preview.tabs", label: "Onglets des sessions", description: "Les vues toujours montrées sous le titre d'une session, en plus du code. Les autres restent dans « Plus ».", category: "Aperçu", scopes: ["workspace"], type: "string", default: "", maxLength: 400 },
  { key: "review.tree", label: "Fichiers du code à relire", description: "Ce que montre l'arborescence en pleine largeur.", details: "« Modifiés » : seulement ce que la session a changé, dans ses dossiers. « Tous » : tout le worktree, les changements en couleur (vert ajouté, orange modifié, rouge supprimé).", category: "Revue", scopes: ["user"], type: "enum", default: "changed", options: [{ value: "changed", label: "Modifiés" }, { value: "all", label: "Tous" }] },
  { key: "review.autoOpen", label: "Ouvrir le code à la fin d'un tour", description: "Seulement si vous n'êtes pas en train d'écrire.", details: "Quand l'agent rend la main avec des tours que vous n'avez pas relus, le code s'ouvre à droite de la conversation sur le premier. Jamais si le panneau montre autre chose, ni sur téléphone : seul « à relire » apparaît alors sur l'onglet Code.", category: "Revue", scopes: ["user"], type: "boolean", default: true },
  { key: "coordination.delivery", label: "Messages entre sessions", description: "Quand un agent écrit à celui d'une autre session.", details: "Un agent peut lister les autres sessions ouvertes, de tous les workspaces, et leur écrire (outils « peers » et « send_message »). « Me demander » : chaque message attend votre accord. « Sessions liées » : remis tout de suite entre deux sessions que vous avez reliées (bouton « Liens »), les autres attendent. « Automatique » : remis tout de suite. Entre deux workspaces, le réglage le plus strict des deux s'applique. Dans tous les cas, au-delà de 10 échanges d'affilée entre agents sans vous, ou de 3 messages envoyés par une session dans un même tour, les suivants attendent votre accord.", category: "Coordination", scopes: ["application", "workspace"], type: "enum", default: "linked", options: [{ value: "approve", label: "Me demander" }, { value: "linked", label: "Sessions liées" }, { value: "auto", label: "Automatique" }] },
  { key: "coordination.remote", label: "Messages entre machines", description: "Avec les sessions de vos autres machines.", details: "Les sessions de cette machine et celles de vos autres machines appairées au même compte du service peuvent se lister et s'écrire. Un message venu d'une autre machine attend votre accord, sauf entre deux sessions que vous avez reliées, si le réglage « Messages entre sessions » le permet des deux côtés. Désactivé : cette machine n'en envoie ni n'en reçoit.", category: "Coordination", scopes: ["application"], type: "boolean", default: true },
  { key: "ci.follow", label: "Suivi des pull requests", description: "Ce que Maalem fait quand la CI d'une session est terminée.", details: "En échec : l'erreur est envoyée à l'agent, qui corrige ; au troisième échec de suite, Maalem s'arrête et vous prévient. Réussie : fusionnée seule si la session est dans un mode qui agit sans demander, sinon Maalem vous demande. Une pull request qui touche à la CI, ou un travail pas encore poussé, attend toujours votre accord. Un brouillon n'est jamais fusionné. GitHub seulement pour l'instant.", category: "Coordination", scopes: ["application", "workspace"], type: "enum", default: "merge", options: [{ value: "merge", label: "Corriger et fusionner" }, { value: "fix", label: "Corriger seulement" }, { value: "off", label: "Ne rien faire" }] },
  { key: "checks.runOnTurnEnd", label: "Lancer à la fin de chaque tour", description: "Dans le worktree de la session qui vient de finir.", category: "Vérifications", scopes: ["application", "workspace"], type: "boolean", default: false },
  { key: "checks.requireForMerge", label: "Exiger pour fusionner", description: "Pas de fusion tant que tout n'est pas au vert.", details: "Toutes les vérifications du workspace doivent avoir réussi sur le code actuel de la session, pour une fusion locale comme pour une pull request. Un admin peut passer outre une fusion en donnant une raison, qui est journalisée.", category: "Vérifications", scopes: ["application", "workspace"], type: "boolean", default: false },
  { key: "budget.session.cost", label: "Budget par session", description: "Coût maximal d'une session.", details: "Dans la devise que l'agent déclare ; 0 : aucun budget. À l'approche de la limite la session le signale ; à la limite elle ne reçoit plus de consigne tant qu'un admin ne relève pas le budget (si le réglage est « Arrêter »).", category: "Budgets", scopes: ["application", "workspace"], type: "number", default: 0, min: 0, max: 100000, step: 0.5 },
  { key: "budget.weekly.cost", label: "Budget par semaine", description: "Coût maximal de toutes les sessions du workspace.", details: "La semaine commence le lundi à 00:00 UTC ; 0 : aucun budget. Une fois atteint, plus aucune session du workspace ne reçoit de consigne avant la semaine suivante ou un relèvement (si le réglage est « Arrêter »).", category: "Budgets", scopes: ["application", "workspace"], type: "number", default: 0, min: 0, max: 1000000, step: 1 },
  { key: "budget.warnAt", label: "Seuil d'alerte", description: "Part du budget à partir de laquelle on prévient.", category: "Budgets", scopes: ["application", "workspace"], type: "number", default: 80, min: 1, max: 99, step: 1, unit: "%" },
  { key: "budget.mode", label: "Budget atteint", description: "Ce qui se passe à la limite.", details: "« Prévenir » note l'événement sans rien bloquer ; « Arrêter » interrompt le tour en cours et refuse les nouvelles consignes.", category: "Budgets", scopes: ["application", "workspace"], type: "enum", default: "stop", options: [{ value: "stop", label: "Arrêter" }, { value: "warn", label: "Prévenir" }] },
  { key: "agents.confinement", label: "Accès aux fichiers", description: "Où les agents peuvent écrire, et s'ils peuvent lire vos secrets.", details: "« Worktrees seulement » : l'agent d'une session ne peut écrire que dans les worktrees de la session (et ses propres dossiers de travail), ni lire vos secrets (~/.ssh, ~/.aws, jetons…), les données de Maalem ou les worktrees des autres sessions. Le reste du disque reste lisible, et le réseau ouvert. S'applique au prochain démarrage de l'agent. Si la machine ne sait pas confiner (macOS : sandbox-exec ; Linux : bubblewrap), la session refuse de démarrer plutôt que de tourner sans protection. Vos vérifications, elles, ne sont pas confinées.", category: "Sécurité", scopes: ["application", "workspace"], type: "enum", default: "off", options: [{ value: "off", label: "Toute la machine" }, { value: "files", label: "Worktrees seulement" }] },
  { key: "update.autoCheck", label: "Rechercher les mises à jour", description: "Sur GitHub, au démarrage puis toutes les six heures.", category: "Mises à jour", scopes: ["application"], type: "boolean", default: true },
  { key: "update.prerelease", label: "Versions préliminaires", description: "Proposer aussi les « pre-releases ».", category: "Mises à jour", scopes: ["application"], type: "boolean", default: false },
];

/** Throws a readable error when `value` is not acceptable for `def`; returns the value to store. */
export function validateSetting(def: SettingDef, value: unknown): SettingValue {
  switch (def.type) {
    case "boolean":
      if (typeof value !== "boolean") throw new Error(`${def.key}: true or false expected`);
      return value;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${def.key}: a number is expected`);
      if (value < def.min || value > def.max) throw new Error(`${def.key}: between ${def.min} and ${def.max}`);
      return value;
    case "string":
      if (typeof value !== "string") throw new Error(`${def.key}: text is expected`);
      if (value.length > (def.maxLength ?? 500)) throw new Error(`${def.key}: ${def.maxLength ?? 500} characters at most`);
      if (/[\u0000-\u001f]/.test(value)) throw new Error(`${def.key}: control characters are not allowed`);
      return value;
    case "enum":
      if (typeof value !== "string" || !def.options.some((o) => o.value === value)) throw new Error(`${def.key}: unknown value`);
      return value;
  }
}

/** Highest to lowest: the order `resolveSetting` follows. */
export const SETTING_PRECEDENCE = ["workspace", "user", "application"] as const;

export interface SettingLayers {
  application?: SettingValues;
  user?: SettingValues;
  workspace?: SettingValues;
}

/** The value in force, and the scope it comes from (`default` when nobody set it). */
export function resolveSetting(def: SettingDef, layers: SettingLayers): { value: SettingValue; from: SettingScope | "default" } {
  for (const scope of SETTING_PRECEDENCE) {
    if (!def.scopes.includes(scope)) continue;
    const v = layers[scope]?.[def.key];
    if (v !== undefined) return { value: v, from: scope };
  }
  return { value: def.default, from: "default" };
}

/** What a settings tab shows for a setting: the tab's own value, else what the scopes below it give (the tab's own scope and the ones under it count, never the ones above). */
export function settingShownIn(def: SettingDef, tab: SettingScope, layers: SettingLayers): SettingValue {
  const from = SETTING_PRECEDENCE.indexOf(tab);
  const below: SettingLayers = {};
  for (const scope of SETTING_PRECEDENCE.slice(from)) below[scope] = layers[scope];
  return resolveSetting(def, below).value;
}
