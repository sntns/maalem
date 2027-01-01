/** French messages of the "misc" area: Preview panels (services, web, API) and Settings. Top-level keys are namespaces owned by this file only (see docs/I18N.md).
 *  `settingDefs.<setting key>` mirrors CORE_SETTINGS (packages/protocol/src/settings.ts): a unit test keeps the two equal. */
export const miscFr = {
  preview: {
    agentShows: "L'agent a ouvert le panneau {panel}",
    open: "Ouvrir",
    noteShown: "L'agent a ouvert l'aperçu {panel} {url}",
    noteHidden: "L'agent a masqué l'aperçu {panel}",
  },
  services: {
    sessionServers: "Serveurs lancés par cette session",
    rescan: "Relire",
    sessionServersHint: "Processus à l'écoute dont le dossier de travail est dans les worktrees de la session. Mis à jour toutes les 5 secondes.",
    scanning: "Analyse…",
    nothingListening: "Rien n'écoute pour l'instant. Demandez à l'agent de lancer l'application (ou un serveur de dev).",
    webPreview: "Aperçu web",
    apiClient: "Client API",
    web: "Web",
    api: "API",
    showOtherPorts: "Voir les autres ports locaux ({count})",
    hideOtherPorts: "Masquer les autres ports locaux ({count})",
    docker: "Conteneurs Docker",
    dockerUnavailable: "Docker indisponible : {reason}.",
    dockerHint: "Rattachés à la session : projet compose ou bind mount dans ses worktrees. Seuls ceux-là peuvent être relus (logs) ou pilotés d'ici.",
    noContainers: "Aucun conteneur lancé depuis cette session.",
    logs: "Logs",
    start: "Démarrer",
    stop: "Arrêter",
    restart: "Redémarrer",
    showOtherContainers: "Voir les autres conteneurs de la machine ({count}, lecture seule)",
    hideOtherContainers: "Masquer les autres conteneurs de la machine ({count}, lecture seule)"
  },
  apiClient: {
    sourcePlaceholder: "openapi.yaml ou http://127.0.0.1:3000/openapi.json",
    loadSpec: "Charger la spécification",
    specHint: "Fichier du worktree (JSON ou YAML, OpenAPI 3 ou Swagger 2), ou URL locale. Sans spécification, saisissez une requête à la main.",
    filterPlaceholder: "Filtrer les opérations…",
    otherTag: "Autres",
    history: "Historique",
    noRequests: "Aucune requête envoyée.",
    server: "Serveur",
    send: "Envoyer",
    missingPathParams: "Paramètre(s) de chemin à renseigner : {names}",
    headerPlaceholder: "En-tête",
    headerValuePlaceholder: "valeur (ex. Bearer …)",
    addHeader: "En-tête",
    bodyPlaceholder: "Corps de la requête (JSON…)",
    localOnly: "Les requêtes partent de la machine où tourne Maalem et n'atteignent qu'elle (localhost, 127.x.x.x). Les redirections ne sont pas suivies. Les en-têtes d'authentification ne sont pas conservés dans l'historique.",
    responseHere: "La réponse s'affichera ici.",
    showHeaders: "Voir les en-têtes ({count})",
    hideHeaders: "Masquer les en-têtes ({count})",
    binary: "Réponse binaire, non affichée.",
    truncated: "Réponse tronquée à 2 Mo.",
    emptyBody: "(corps vide)",
    bytes: "{n} o",
    kilobytes: "{n} Ko"
  },
  webPreview: {
    proxied: "Servi depuis la machine où tourne Maalem, à travers votre connexion.",
    invalidAddress: "Adresse invalide.",
    localOnly: "Seules les adresses locales (localhost, 127.x.x.x) sont affichées ici.",
    selfOrigin: "C'est l'adresse de Maalem lui-même : choisissez le serveur de l'application.",
    reload: "Recharger",
    openInTab: "Ouvrir dans un onglet",
    pickServer: "Choisissez un serveur dans l'onglet Services, ou saisissez une adresse locale.",
    frameTitle: "Aperçu de l'application",
    footer: "L'aperçu charge le serveur depuis votre navigateur : à distance, redirigez le port (ex. {code}). Si la page refuse d'être encadrée, utilisez « Ouvrir dans un onglet »."
  },
  settingsView: {
    outOfRange: "Entre {min} et {max}.",
    title: "Réglages",
    tabs: {
      user: { label: "Mes préférences", hint: "Les vôtres, dans tous les workspaces et sur tous vos appareils." },
      application: { label: "Toute l'installation", hint: "Ce qui vaut pour tout le monde, sauf si un workspace en décide autrement." },
    },
    groups: {
      appearance: "Apparence",
      work: "Pendant le travail",
      newSessions: "Nouvelles sessions",
      autonomy: "Ce que les agents font seuls",
      checks: "Vérifications",
      budgets: "Budget",
      updates: "Mises à jour",
      other: "Extensions",
    },
    search: "Rechercher un réglage",
    ofWorkspace: "Workspace {name}",
    ofAWorkspace: "D'un workspace",
    openWorkspace: "Ouvrez un workspace pour changer ces réglages : ils sont sur sa page.",
    adminOnly: "Seuls les administrateurs changent ces réglages. Vous les voyez tels qu'ils sont.",
    noneMatch: "Aucun réglage ne correspond.",
    modifiedHere: "Réglé ici",
    reset: "Réinitialiser",
    copyKey: "Copier la clé",
    overridden: "Le workspace « {name} » en décide autrement.",
    origin: {
      default: "Valeur par défaut.",
      application: "Vient de toute l'installation.",
      user: "Vient de vos préférences.",
      workspace: "Vient du workspace « {name} ».",
    },
    on: "activé",
    off: "désactivé",
  },
  settingCategories: {
    appearance: "Apparence",
    sessions: "Sessions",
    review: "Revue",
    coordination: "Coordination",
    checks: "Vérifications",
    budgets: "Budgets",
    security: "Sécurité",
    updates: "Mises à jour",
    preview: "Vues des sessions"
  },
  settingDefs: {
    ui: {
      theme: {
        label: "Thème",
        description: "Sombre, clair, ou comme le système.",
        options: { dark: "Sombre", light: "Clair", system: "Système" },
      },
      zoom: {
        label: "Zoom",
        description: "Taille du texte et des espaces.",
      },
      codeFontFamily: {
        label: "Police du code",
        description: "Une police à chasse fixe installée sur votre machine.",
      },
      language: {
        label: "Langue",
        description: "Menus et messages.",
        options: { auto: "Automatique", fr: "Français", en: "English" },
      },
      notifications: {
        label: "Notifications",
        description: "Quand une session vous attend, échoue ou termine un tour.",
        details: "Seulement si vous n'êtes pas en train de regarder la session. Le navigateur ou l'application demande l'autorisation la première fois.",
      },
    },
    sessions: {
      resumeOnStart: {
        label: "Reprendre au démarrage",
        description: "Relance les sessions actives quand Maalem redémarre.",
        details: "Au plus 8 sessions, les plus récentes. Les autres restent suspendues jusqu'au prochain message.",
      },
      defaultAgent: {
        label: "Agent",
        description: "Celui qui est proposé au départ.",
      },
      defaultMode: {
        label: "Mode",
        description: "Ce qu'une nouvelle session peut faire sans demander.",
        details: "Le mode dans lequel démarre une session ; on peut le changer ensuite dans la session, et une session dont le mode a déjà été choisi le garde. Les modes qui agissent sans demander engagent tous les membres : seul un admin règle ceci.",
        options: { default: "Manuel (demander)", acceptEdits: "Accepter les modifications", plan: "Plan", auto: "Auto", bypassPermissions: "Tout autoriser" },
      },
    },
    preview: {
      tabs: {
        label: "Onglets des sessions",
        description: "Les vues toujours montrées sous le titre d'une session, en plus du code. Les autres restent dans « Plus ».",
      },
    },
    review: {
      tree: {
        label: "Fichiers du code à relire",
        description: "Ce que montre l'arborescence en pleine largeur.",
        details: "« Modifiés » : seulement ce que la session a changé, dans ses dossiers. « Tous » : tout le worktree, les changements en couleur (vert ajouté, orange modifié, rouge supprimé).",
        options: { changed: "Modifiés", all: "Tous" },
      },
      autoOpen: {
        label: "Ouvrir le code à la fin d'un tour",
        description: "Seulement si vous n'êtes pas en train d'écrire.",
        details: "Quand l'agent rend la main avec des tours que vous n'avez pas relus, le code s'ouvre à droite de la conversation sur le premier. Jamais si le panneau montre autre chose, ni sur téléphone : seul « à relire » apparaît alors sur l'onglet Code.",
      },
    },
    coordination: {
      delivery: {
        label: "Messages entre sessions",
        description: "Quand un agent écrit à celui d'une autre session.",
        details: "Un agent peut lister les autres sessions ouvertes, de tous les workspaces, et leur écrire (outils « peers » et « send_message »). « Me demander » : chaque message attend votre accord. « Sessions liées » : remis tout de suite entre deux sessions que vous avez reliées (bouton « Liens »), les autres attendent. « Automatique » : remis tout de suite. Entre deux workspaces, le réglage le plus strict des deux s'applique. Dans tous les cas, au-delà de 10 échanges d'affilée entre agents sans vous, ou de 3 messages envoyés par une session dans un même tour, les suivants attendent votre accord.",
        options: { approve: "Me demander", linked: "Sessions liées", auto: "Automatique" },
      },
      remote: { label: "Messages entre machines", description: "Avec les sessions de vos autres machines.", details: "Les sessions de cette machine et celles de vos autres machines appairées au même compte du service peuvent se lister et s'écrire. Un message venu d'une autre machine attend votre accord, sauf entre deux sessions que vous avez reliées, si le réglage « Messages entre sessions » le permet des deux côtés. Désactivé : cette machine n'en envoie ni n'en reçoit." },
    },
    ci: {
      follow: {
        label: "Suivi des pull requests",
        description: "Ce que Maalem fait quand la CI d'une session est terminée.",
        details: "En échec : l'erreur est envoyée à l'agent, qui corrige ; au troisième échec de suite, Maalem s'arrête et vous prévient. Réussie : fusionnée seule si la session est dans un mode qui agit sans demander, sinon Maalem vous demande. Une pull request qui touche à la CI, ou un travail pas encore poussé, attend toujours votre accord. Un brouillon n'est jamais fusionné. GitHub seulement pour l'instant.",
        options: { merge: "Corriger et fusionner", fix: "Corriger seulement", off: "Ne rien faire" },
      },
    },
    checks: {
      runOnTurnEnd: {
        label: "Lancer à la fin de chaque tour",
        description: "Dans le worktree de la session qui vient de finir.",
      },
      requireForMerge: {
        label: "Exiger pour fusionner",
        description: "Pas de fusion tant que tout n'est pas au vert.",
        details: "Toutes les vérifications du workspace doivent avoir réussi sur le code actuel de la session, pour une fusion locale comme pour une pull request. Un admin peut passer outre une fusion en donnant une raison, qui est journalisée.",
      },
    },
    budget: {
      session: {
        cost: {
          label: "Budget par session",
          description: "Coût maximal d'une session.",
          details: "Dans la devise que l'agent déclare ; 0 : aucun budget. À l'approche de la limite la session le signale ; à la limite elle ne reçoit plus de consigne tant qu'un admin ne relève pas le budget (si le réglage est « Arrêter »).",
        },
      },
      weekly: {
        cost: {
          label: "Budget par semaine",
          description: "Coût maximal de toutes les sessions du workspace.",
          details: "La semaine commence le lundi à 00:00 UTC ; 0 : aucun budget. Une fois atteint, plus aucune session du workspace ne reçoit de consigne avant la semaine suivante ou un relèvement (si le réglage est « Arrêter »).",
        },
      },
      warnAt: {
        label: "Seuil d'alerte",
        description: "Part du budget à partir de laquelle on prévient.",
      },
      mode: {
        label: "Budget atteint",
        description: "Ce qui se passe à la limite.",
        details: "« Prévenir » note l'événement sans rien bloquer ; « Arrêter » interrompt le tour en cours et refuse les nouvelles consignes.",
        options: { stop: "Arrêter", warn: "Prévenir" },
      },
    },
    agents: {
      confinement: {
        label: "Accès aux fichiers",
        description: "Où les agents peuvent écrire, et s'ils peuvent lire vos secrets.",
        details: "« Worktrees seulement » : l'agent d'une session ne peut écrire que dans les worktrees de la session (et ses propres dossiers de travail), ni lire vos secrets (~/.ssh, ~/.aws, jetons…), les données de Maalem ou les worktrees des autres sessions. Le reste du disque reste lisible, et le réseau ouvert. S'applique au prochain démarrage de l'agent. Si la machine ne sait pas confiner (macOS : sandbox-exec ; Linux : bubblewrap), la session refuse de démarrer plutôt que de tourner sans protection. Vos vérifications, elles, ne sont pas confinées.",
        options: { off: "Toute la machine", files: "Worktrees seulement" },
      },
    },
    update: {
      autoCheck: {
        label: "Rechercher les mises à jour",
        description: "Sur GitHub, au démarrage puis toutes les six heures.",
      },
      prerelease: {
        label: "Versions préliminaires",
        description: "Proposer aussi les « pre-releases ».",
      },
    },
    git: {
      pollSeconds: {
        label: "Rafraîchissement du graphe Git",
        description: "Entre deux relectures de l'historique, tant que l'onglet est visible.",
      },
    },
    github: {
      pollSeconds: {
        label: "Rafraîchissement de GitHub",
        description: "Entre deux relectures des demandes, tant que l'onglet est visible.",
        details: "Chaque relecture compte dans les limites de débit de l'API : un intervalle trop court les épuise.",
      },
    },
    gitlab: {
      pollSeconds: {
        label: "Rafraîchissement de GitLab",
        description: "Entre deux relectures des demandes, tant que l'onglet est visible.",
        details: "Chaque relecture compte dans les limites de débit de l'API : un intervalle trop court les épuise.",
      },
    },
  },
};
