<p align="center"><img src="assets/logo/maalem.svg" alt="Maalem" width="96" height="96"></p>

# Maalem

[English](README.md) · **Français**

Superviser des agents de code (ACP) au lieu de coder : une session = un worktree git, relecture des diffs, coordination entre sessions, livraison par tâche.
Détails d'architecture, sécurité et limites : [SPIKE.md](SPIKE.md). Les agents (Claude Code, toute CLI ACP) et l'émulateur Android sont des extensions : voir [docs/EXTENSIONS.md](docs/EXTENSIONS.md) (en anglais). Retrouver vos sessions depuis un téléphone via un service que vous hébergez (connexion GitHub, MongoDB, STUN) : [docs/RELAY.md](docs/RELAY.md) (en anglais).

## Essayer en local

Prérequis : [Bun](https://bun.sh), git, et un Claude Code déjà connecté sur cette machine (l'adaptateur ACP réutilise votre connexion). Optionnels : `docker` (onglet Services), le SDK Android (`ANDROID_HOME` ou emplacement par défaut ; onglet Android), `gh` (pull requests).

```bash
bun install
bun run start
```

Au **premier lancement**, le terminal affiche un lien de connexion (`http://127.0.0.1:4317/#token=…`) : ouvrez-le une fois, vous êtes administrateur. Plus tard :

```bash
bun run login-link        # réaffiche le lien tant que le jeton d'origine n'a pas été renouvelé
```

Premiers pas dans l'interface :
Au premier lancement, un administrateur est guidé par un **assistant de démarrage** : dire comment vous appeler (nom et email, proposés d'après le compte de l'agent quand il en a un ; modifiables ensuite dans le menu du compte), choisir un agent et le tester (installé, démarre, parle ACP, ouvre une session, répond éventuellement à un court message), créer un workspace, puis ajouter un dépôt, soit un dossier local, soit une URL distante que Maalem clone pour vous (`https`, ou `ssh` avec les clés de l'utilisateur du daemon ; il ne demande jamais de mot de passe). La page **Premiers pas** (dans le menu du compte, en bas à gauche) garde la liste d'étapes et les idées clés à portée de main. Les mêmes étapes à la main :

1. **Créez un workspace** (écran d'accueil) : il regroupe les dépôts d'un même projet, par exemple le back et le front.
2. **Ajoutez-y un ou plusieurs dépôts** déjà commités : « Choisir un dossier… » parcourt les dossiers de la machine du daemon (les dépôts git sont repérés), ou saisissez un chemin.
3. **Créez une session** (*Nouvelle session*, dans la colonne de gauche : cases des dépôts du workspace + consigne) : l'agent travaille dans son propre worktree par dépôt.
4. Vues de la session : le **Transcript** est la page de la session, et une rangée d'onglets sous son titre contient ce qui sert à contrôler son résultat : **Code**, **Fichiers**, **Vérifications** (les commandes du workspace, en échec ou réussies), **Pull request** (sa CI en direct : jobs, étapes, journal de ce qui a échoué, à envoyer à l'agent ou à relancer ; puis commit, push, pull request ou fusion locale, par dépôt), puis « Plus » avec les vues du résultat qui tourne : Web, client API, Services (serveurs, Docker), Android, QEMU, Terminal, Documents. La rangée ne change pas selon ce qui tourne : un administrateur choisit dans la page du workspace celles qui y restent, et un agent peut en ajouter une pour sa session. **Code** se relit tour par tour : chaque réponse de l'agent laisse une carte dans le Transcript (« Tour 3 · à relire »), Code montre un tour à la fois avec la première phrase de l'agent, et « Relu, tour suivant » passe au suivant (commentaires de revue, « Envoyer la revue à l'agent ») ; quand l'agent rend la main avec des tours à relire, il s'ouvre de lui-même sur le premier dès que vous n'êtes pas en train d'écrire à l'agent, sauf si le panneau montre autre chose (réglage `review.autoOpen`). La **colonne de gauche** porte le nom du workspace (son menu contient les réglages du workspace) avec la recherche à côté, la **Vue d'ensemble**, puis les sessions avec un point de couleur (bleu travaille, orange vous attend, vert fini et pas encore vu, rouge erreur) et une ligne qui dit où en est chacune (« + » en crée une, la flèche récupère les vôtres), ce qui vous attend, et votre compte. La **Vue d'ensemble** montre tout le workspace en onglets : *Agents* (ce qui attend votre décision, puis ce que fait chaque agent et ce qu'il y a à en contrôler), *CI* (ce qui tourne sur chaque dépôt GitHub du workspace, les échecs d'abord), *Dépôts* (le code des dossiers des dépôts, chacun avec sa branche, lisible sans aucune session), le graphe Git, les pull requests et merge requests, *Messages*, et *Tâches* dès qu'il y en a une (glisser pour réordonner, clic droit pour masquer, `Ctrl/⌘ 1…9` pour sauter). `Ctrl/⌘ B` la masque et la fait revenir ; `⌘N` crée une session dans l'app de bureau. Un clic sur un onglet l'ouvre dans un panneau à droite du Transcript, un clic sur l'onglet ouvert le ferme ; Code dit « 3 à relire » et s'ouvre sur le premier d'entre eux (quand tout est relu, sur ce qui n'est pas encore sur main), et les fichiers ouverts sont une ligne de la vue Fichiers (un fichier modifié s'ouvre sur ses changements). Le panneau peut prendre toute la largeur, `Échap` rend sa place au Transcript. `Ctrl/⌘ K` ouvre une palette pour aller à n'importe quelle session (ce qui vous attend d'abord) ou lancer une action, `Ctrl/⌘ P` trouve un fichier de la session ouverte, et `⌃Tab` revient à la session précédente dans l'app de bureau.
   Maalem suit la CI des pull requests ouvertes par ses sessions (GitHub) : un échec repart à l'agent, deux fois de suite au plus ; une réussite est fusionnée seule si la session agit sans demander, sinon la question vous est posée (réglage *Suivi des pull requests* de la page Workspace).
**Récupérer vos sessions** (proposé par l'assistant de démarrage ; ensuite, la flèche à côté de *Sessions* dans la colonne de gauche, ou le menu du compte ; administrateurs) : les conversations que votre agent a gardées sur cette machine, par projet. Maalem garde une copie de celles que vous choisissez, qui reste quand l'agent efface les siennes, et ne démarre rien. Une session récupérée est sur cette même page et dans ⌘K, à lire ; **Reprendre ici** la continue dans un worktree neuf, sur sa branche, avec ses fichiers non commités si vous le voulez. L'original n'est jamais touché, et *Remettre* la rend à l'agent. Tout agent dont l'extension lit l'historique peut participer ; Claude Code est le seul pour l'instant. Les sessions lancées dans le cloud de claude.ai ne sont pas stockées sur la machine et n'apparaissent pas.

5. **Tâches** (propres au workspace) : regrouper plusieurs sessions/dépôts, valider leur contrat partagé, puis **Livraison** (commit, push, PR, fusion).
   **Messages entre sessions** : les agents s'écrivent (outils `peers` et `send_message`). Vous lisez ce qu'ils se disent dans le fil **Messages** (un onglet de la Vue d'ensemble), pas dans les Transcripts, qui n'en gardent qu'une ligne avec un lien. Le réglage du workspace *Messages entre sessions* décide : *Me demander* (par défaut, chaque message attend votre accord, et vous pouvez le modifier), *Sessions liées* (remis tout de suite entre sessions que vous avez reliées) ou *Automatique*. Même alors, plus de 10 échanges d'affilée entre agents sans vous, ou plus de 3 messages d'une session dans un même tour, vous attendent.
6. **Comptes** : seuls les administrateurs créent des workspaces et y ajoutent des dépôts. La page pour inviter quelqu'un est retirée pour l'instant ; le daemon garde les comptes.

Le workspace appartient à la fenêtre, comme dans VS Code. Son nom, en haut de la colonne de gauche, est un menu qui permet d'en changer, dit ce qui attend dans chacun, et ouvre n'importe lequel dans sa propre fenêtre (le bouton de sa ligne, ou ⌘/Ctrl + clic) ; s'il en a déjà une, elle passe devant. L'application de bureau rouvre ses fenêtres là où elles étaient, et ouvre les liens de Claude (artefacts) dans un volet à droite de la même fenêtre, avec sa propre connexion à claude.ai ; tous les autres liens vont dans votre navigateur. *Réglages du workspace*, dans ce même menu, ouvre sa page : ses dépôts (avec un explorateur en lecture seule de leurs propres dossiers), et ce qui vaut pour toutes ses sessions, en quatre onglets : Général (dépôts, nouvelles sessions, recettes, vues sous le titre d'une session), Autonomie des agents (messages entre sessions, accès aux fichiers, règles d'approbation), Vérifications et budget, Équipe. Les fichiers appartiennent à une session : son onglet Fichiers ouvre son worktree à côté du Transcript, ses changements en couleur. Les sessions elles-mêmes sont dans la colonne de gauche (les sous-sessions sous leur parente, un point de couleur, le nombre de tours à relire), dans la Vue d'ensemble et dans ⌘K.

Données : `~/.maalem/` (SQLite, token du propriétaire, worktrees des sessions multi-dépôts). Autre dossier : `MAALEM_DATA=/chemin bun run start`. Autre port : `PORT=4400`.
Pour un essai jetable : `MAALEM_DATA=$(mktemp -d) bun run start`.

## Version bureau (Electron)

```bash
bun run desktop                              # fenêtre sur le daemon local (démarré ou réutilisé), déjà connecté
MAALEM_URL=https://hote:4317 bun run desktop # fenêtre sur un daemon distant (connexion avec votre jeton)
MAALEM_DEBUG_PORT=9333 bun run desktop       # débogage Chromium sur 127.0.0.1:9333 (DevTools, scripts)
```

La fenêtre est une simple coque : aucune API Node dans la page, pas de preload, navigation limitée à l'origine du daemon (les liens s'ouvrent dans le navigateur système). Le jeton du propriétaire devient un cookie HttpOnly, il n'apparaît dans aucune URL.
Menu View → Toggle Developer Tools pour déboguer l'interface. Le daemon n'est arrêté à la fermeture que s'il a été démarré par la fenêtre.

Les installateurs (macOS, signé et notarisé ; Linux ; Windows, non signé) sont produits par le workflow *Release* quand on pousse un tag `v*` : voir [docs/RELEASING.md](docs/RELEASING.md) (en anglais). L'application cherche les nouvelles versions sur GitHub.

Les réglages (vos préférences, et toute l'installation) sont dans le menu du compte, en bas de la colonne de gauche, ou `Ctrl/⌘ ,`.

## Vérifier

```bash
bun run typecheck
(cd packages/daemon && bun test)
(cd packages/ui && bunx vitest run)
bun run e2e:auth && bun run e2e:preview     # sans agent
bun run e2e:review /chemin/d/un/depot       # avec de vrais agents (les autres e2e:* aussi)
```

Attention : un agent n'est pas confiné à son worktree et hérite de votre configuration Claude (connecteurs, Bash autorisé). Voir SPIKE.md, section « Accounts ».

## Contribuer et licence

Voir [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) et [SECURITY.md](SECURITY.md). Licence [MIT](LICENSE).

Maalem est un projet indépendant, non affilié à Anthropic, ni parrainé ou approuvé par elle ; « Claude » et son symbole sont des marques d'Anthropic (voir `packages/ui/public/agents/README.md`).
