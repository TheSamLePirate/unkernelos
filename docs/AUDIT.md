# Audit du 25 décembre 2026

État du code au commit `0ccc897`. Ce document recense les défauts, les risques et les lenteurs, avec leur correction. **Rien de ce qui suit n'est corrigé** : c'est une liste de travail.

## En bref

unkernelOS est solide sur son parcours principal (démarrer, créer, publier avec Forge, reprendre hors connexion) et léger au repos. Ses faiblesses sont ailleurs : **des pertes de fichiers silencieuses** dans les fonctions voisines, et des messages qui annoncent une réussite sans l'avoir vérifiée.

| Gravité | Nombre | Sens |
|---|---|---|
| Critique | 3 | détruit des fichiers ou un dépôt sans prévenir |
| Élevée | 19 | perd du travail, ou une fonction annoncée ne marche pas |
| Moyenne | 63 | gêne réelle, contournable |
| Faible | 46 | détail, confort, propreté du code |

**Dix-huit points de sécurité** sont traités à part et ne sont pas publiés tant qu'ils ne sont pas corrigés. Les protections réelles et leurs limites sont décrites dans [Confidentialité](confidentialite.md).

### Par quoi commencer

1. **C1, C2, C3** : quelques lignes chacun, et ils effacent des données.
2. **E11 et E12** : une seule fonction de fermeture, et des messages de réussite qui disent vrai.
3. **E4, E5, E17** : trois fonctions livrées qui ne marchent pas ; corrections courtes.
4. **E15** : une valeur invalide ne doit plus effacer les réglages.
5. **Un contrôle sur les pull requests** ([Construction](#construction-et-tests)), pour ne plus découvrir les erreurs au déploiement.

## Méthode

- Lecture de `src/`, `public/`, `server/`, `scripts/`, du workflow et du Companion par six relecteurs, chacun sur un domaine. Quelques très gros fichiers n'ont été lus qu'en partie : code des paysages 3D, fonds WGSL livrés, démo Rust.
- Les points les plus graves ont été relus une seconde fois, et ceux qui le permettaient **reproduits**.
- Types, 152 tests unitaires, dépendances, code inutilisé, performances et accessibilité mesurés le même jour.

La colonne « Preuve » dit ce qui a été fait : **reproduit** (vu en vrai, dans la machine Linux ou avec les mêmes commandes), **code** (toute la chaîne lue, non exécutée), **à confirmer** (dépend d'un comportement non essayé).

## Mesures

Version de production, Chrome sans affichage, Mac M1 Max. Un téléphone sera nettement plus lent ; il n'a pas été mesuré.

| Mesure | Résultat |
|---|---|
| Démarrage jusqu'à Linux prêt, en local | 1,8 s |
| Bureau vide : fil principal occupé | 1,3 % |
| Quatre fenêtres au repos | 1,6 % |
| Quatre fenêtres, un texte qui change 10 fois par seconde | 2,1 % |
| Bureau classique, huit apps ouvertes | 3,4 %, 51 Mo de mémoire JavaScript |
| JavaScript et CSS de tout le site | 5,6 Mo, 1,7 Mo compressés |
| Plus gros fichiers | noyau 13,3 Mo ; bureau 3D 1,1 Mo, chargé à la demande |
| Site publié | environ 994 Mo, pour une limite annoncée de 1 Go |
| axe-core, WCAG 2.1 A et AA, six écrans | un seul défaut : zoom bloqué |
| `bun audit` | aucune faille connue |
| Types, tests | aucun échec, 152 tests |

Ces chiffres ont fait **baisser** la gravité de plusieurs lenteurs repérées à la lecture : le mécanisme est réel, mais son coût est faible sur un ordinateur.

---

## Critique

### <a id="c1"></a>C1. Dans un dossier relié à l'ordinateur, Git efface les fichiers voisins

**Où** : `src/core/host-mount.ts:236`. **Preuve** : reproduit.

`rmdir` doit refuser un dossier non vide. Ici, il efface tout son contenu (`removeEntry(name, { recursive: dir })`). Or Git appelle `rmdir` sur les dossiers qu'il croit vides.

Essai dans la machine : un dossier contient `suivi.txt` et `non-suivi.txt`. `git rm d/suivi.txt` supprime **les deux, et le dossier**, sur le vrai disque de l'ordinateur. `git switch` et `git stash` appellent la même fonction.

**Correction** : `recursive: false`, et traduire l'erreur du navigateur en `ENOTEMPTY`. Ajouter un test avec un dossier non vide.

### <a id="c2"></a>C2. L'app Git remplace un dépôt GitHub qui porte le même nom

**Où** : `src/core/git-service.ts:606-627`. **Preuve** : reproduit avec git.

« Mettre en ligne » réutilise sans question un dépôt existant du même nom. Si l'envoi est refusé, le script récupère la branche distante, puis force : `--force-with-lease` compare alors à la valeur qu'il vient de lire, et ne protège plus rien. Un dossier `blog` tout neuf remplace l'historique du vrai dépôt `blog`. `github.deployPages` et `osctl deploy-pages` font de même.

**Correction** : supprimer l'envoi forcé, et faire passer l'app Git par `Publisher` de Forge, qui a déjà ces protections.

### <a id="c3"></a>C3. « Nouveau fichier » vide un fichier existant

**Où** : `FileExplorerApp.tsx:414`, `CodeIdeApp.tsx:679`. **Preuve** : code.

Aucun test d'existence. Dans Fichiers, les fichiers cachés ne sont pas montrés : créer `.env` alors qu'il existe le vide, sans message ni corbeille. Renommer, copier, déplacer et « Envoyer des fichiers » remplacent de même (`fs-service.ts:209`, `FileExplorerApp.tsx:523`).

**Correction** : refuser dans `fs-service` (création exclusive, `mv -n`, `cp -n`), et proposer « Remplacer ? » dans les apps.

---

## Élevée

| | Défaut | Où | Preuve | Correction |
|---|---|---|---|---|
| <a id="e1"></a>**E1** | **Mettre Linux en veille avec un dossier relié perd la session.** La reprise exige ce dossier, qu'on ne lui redonne pas ; la machine redémarre à neuf, sans le dire. Sans dossier relié, tout revient. | `vm-service.ts:813` | reproduit, avec témoin | Démonter avant la veille, ou la refuser. Toujours dire quand une session n'a pas pu reprendre. |
| <a id="e2"></a>**E2** | **Si le disque ne s'ouvre pas, Linux démarre sur un disque vide en mémoire**, et l'écran affiche toujours « Rapide ». On croit avoir tout perdu, ou on travaille pour rien. | `vm-service.ts:923` ; `disk.notice` d'unkernel n'est jamais lu | code | Lire cet avis, prévenir, bloquer « Restaurer » et « Effacer ». |
| <a id="e3"></a>**E3** | **« Effacer le disque » laisse le disque intact** quand « Garder le disque » est éteint, tout en annonçant « Disque effacé ». | `vm-service.ts:739`, `:1119` | code | Recalculer l'emplacement réel, effacer les deux. |
| <a id="e4"></a>**E4** | **T3 Code ne démarre jamais.** Le script commence par `pkill -f "t3 start…"`, qui correspond à sa propre ligne de commande : il se tue avant de lancer quoi que ce soit. | `t3code-store.ts:553` | reproduit | Garder le numéro du processus dans un fichier, et arrêter dans une commande séparée. |
| <a id="e5"></a>**E5** | **Le modèle « Serveur Bun » peut être publié comme un site**, qui ne marche pas, avec « Votre app est en ligne ». Il a un `index.html`, seul critère regardé après un retour à l'accueil. | `forge/guest-scripts.ts:87`, `forge-store.ts:243` | reproduit | Garder `publishable` dans `meta.json`. Couvrir le vrai modèle dans les tests. |
| <a id="e6"></a>**E6** | **Relancer un modèle du Catalogue réécrit le projet modifié.** Dossier fixe, aucun test, pas d'historique Git. | `StoreApp.tsx:48` | code | Ouvrir le dossier existant, ou prendre `nom-2`. |
| <a id="e7"></a>**E7** | **Désinstaller PostgreSQL efface les bases**, alors que la question promet « Vos documents et vos réglages restent ». | `linux-apps/scripts.ts:160` (`apt-get purge`) | code et sources du paquet | `remove` pour les services, ou le dire. |
| <a id="e8"></a>**E8** | **Changer de compte IA dans Forge peut ne rien changer.** Un jeton d'abonnement expiré passe toujours avant la nouvelle clé ; Pi prend toujours OpenAI avant Gemini. | `forge/Connect.tsx:104`, `forge-store.ts:131` | code | Vider l'ancien jeton, enregistrer le fournisseur choisi. |
| <a id="e9"></a>**E9** | **Pas de versions pour un projet sans dépôt Git** (modèles du Catalogue, dossiers faits à la main), sous le texte « Une version est gardée après chaque demande ». | `forge/guest-scripts.ts:45` | code | Créer le dépôt avant la première demande. |
| <a id="e10"></a>**E10** | **L'app Git publie sans chercher de clés**, dans un dépôt public par défaut. Ouverte sur `~/workspace`, elle propose de publier **tous** les projets. | `git-service.ts:543`, `GitApp.tsx:58` | code | Même correction que C2. |
| <a id="e11"></a>**E11** | **Du travail non enregistré se perd sans question** : fermeture par le menu du dock ou en bureau classique, onglet non affiché de l'Éditeur, autre fichier ouvert dans Fichiers, fermeture de la page. | `ContextMenu.tsx:46`, `WindowFrame.tsx:100`, `CodeIdeApp.tsx:407`, `FileExplorerApp.tsx:345` | code | Une seule fonction de fermeture dans `wm-store`, `dirty` calculé sur tous les onglets, `beforeunload`. |
| <a id="e12"></a>**E12** | **Des réussites annoncées à tort** : « Tout est enregistré » et « Fichiers ajoutés » s'affichent même si l'écriture a échoué ; l'onglet passe alors pour propre. | `CodeIdeApp.tsx:475`, `FileExplorerApp.tsx:523` | code | Compter les réussites, nommer les échecs. |
| <a id="e13"></a>**E13** | **Fichiers peut écrire le texte d'un fichier dans un autre** : la cible change avant la fin de la lecture. Un message « Fichier illisible » ou un fichier binaire peut aussi être enregistré à la place du vrai contenu. | `FileExplorerApp.tsx:345`, `:375` | code ; course à confirmer | Verrouiller pendant la lecture, ignorer une réponse périmée, refuser le binaire. |
| <a id="e14"></a>**E14** | **Une automatisation à intervalle se relance toutes les 5 secondes** tant que la première n'est pas finie : 36 fois pour une tâche de 3 minutes. | `workflows-store.ts:116` | reproduit par simulation | Retenir les automatisations en cours. |
| <a id="e15"></a>**E15** | **Une valeur invalide envoyée par un agent efface tous les réglages** au rechargement suivant. | `agent-os-api.ts:2228`, `settings.ts:93` | reproduit | Valider avant d'écrire ; au chargement, n'écarter que le champ fautif. |
| <a id="e16"></a>**E16** | **Modifier une source ou un script allumé l'exécute pendant la frappe** : `rm -rf ~/workspace/vieux` passe par `rm -rf ~/workspace`. | `ReactiveModStudioPane.tsx:228`, `:349` | code | Brouillon et bouton « Appliquer ». |
| <a id="e17"></a>**E17** | **Dans Preuves, les boutons ∀, ∃, ¬ et ⊥ insèrent une syntaxe que Poule refuse.** | `ProofStudioApp.tsx:79` | reproduit avec Poule | `forall (x : T). `, `exists (x : T). `, ` -> Bottom`, `Bottom`. |
| <a id="e18"></a>**E18** | **« Mode privé : rien n'est conservé » est faux.** Les textes copiés sont toujours enregistrés en clair, et le mode s'éteint au rechargement. | `Desktop.tsx:754`, `clipboard-store.ts:28`, `context-store.ts:307` | code | Ne rien enregistrer en mode privé, garder le mode. |
| <a id="e19"></a>**E19** | **Requêtes web joint le jeton GitHub à la requête suivante**, même vers un autre site. | `ApiClientApp.tsx:68`, `:104` | code | Vider le jeton quand le site change, et montrer qu'il est joint. |

---

## Moyenne

### Machine et stockage

| Défaut | Où | Correction |
|---|---|---|
| Après `poweroff`, l'écran reste sur « Votre bureau est prêt », sans bouton. Reproduit. | `BootOverlay.tsx:31` | Traiter la phase `stopped` : « Démarrer ». |
| Un navigateur trop ancien reçoit « Un nouvel essai suffit le plus souvent » ; la vraie raison est en anglais et repliée. | `vm-service.ts:781`, `BootOverlay.tsx:60` | Un écran à part, avec les navigateurs qui conviennent. |
| Une nouvelle image Linux efface la copie hors connexion complète, et casse les onglets restés ouverts. Elle change souvent sans raison : outils pris en « dernière version », `bun.lock` dans la clé du cache. | `sw.js:174`, `deploy-pages.yml:51` | Prévenir avant d'effacer ; fixer les versions ; ne mettre qu'unkernel dans la clé. |
| Après un redémarrage de Linux, un dossier relié semble encore l'être : ce qu'on y écrit reste dans Linux. | `host-mount.ts:350` | Vider la liste, proposer de relier à nouveau. |
| `mv readme.md README.md` dans un dossier relié peut supprimer le fichier (disque qui ignore la casse). À confirmer. | `host-mount.ts:242` | `move()`, ou un nom intermédiaire. |
| Le réglage de flou, et celui des profils, sont sans effet : le thème impose 28 px. | `mod-store.ts:2870` | Une seule source pour le flou. |
| Des fenêtres Linux vides restent après un redémarrage ; une nouvelle app peut y rester noire (à confirmer). | `wayland-host.ts:440` | Les fermer quand la machine change. |
| 134 Mo téléchargés sans demander, 12 s après l'ouverture, y compris en 4G sur iPhone. | `main.tsx:61` | Attendre que Linux tourne ; sur téléphone, attendre Forge. |
| Des noms de fichiers faux dans Fichiers et l'Éditeur, quand la taille d'un vieux fichier contient l'année. Reproduit. | `fs-service.ts:60` | `find -printf`, ou retirer les huit premiers champs. |

### Forge, Git et Catalogue

| Défaut | Où | Correction |
|---|---|---|
| Un `.env` que le projet importé n'ignore pas est publié sans avertissement. Reproduit. | `publish.ts:481` | Bloquer `.env`, `*.pem`, `id_*`. |
| « Moi seulement » est définitif : le projet ne peut plus devenir un site. | `Publish.tsx:104` | Permettre de changer. |
| Une installation de plus de deux minutes échoue, et « Réessayer » laisse des paquets à moitié installés. | `guest-scripts.ts:62`, `forge-store.ts:515` | Compter après l'installation ; un fichier témoin de fin. |
| Les serveurs d'aperçu ne s'arrêtent jamais ; cinq projets ouverts, cinq serveurs. | `forge-store.ts:362` | Arrêter celui du projet quitté. |
| « Revenir ici » reste possible pendant que l'agent travaille : versions mélangées. | `ForgeApp.tsx:281` | Le désactiver pendant une demande. |
| Un contrôle Git du projet importé (husky…) empêche les versions, sans message. | `guest-scripts.ts:46` | `--no-verify` pour les commits de Forge. |
| Deux apps en aperçu partagent leurs bases IndexedDB, entre elles et avec le bureau. | `vm-ws.js:34` | Préfixer aussi IndexedDB. |
| « Changer » le compte GitHub depuis l'accueil de Forge ferme la fenêtre aussitôt. | `Connect.tsx:166` | Ouvrir la fenêtre de compte. |
| La limite d'appels de GitHub est présentée comme un manque de droits. Reproduit. | `github-rest.ts:81` | Lire `x-ratelimit-remaining`. |
| Git : « Retirer de la sélection » n'a pas d'effet, tout est enregistré. | `git-service.ts:411` | N'ajouter tout que si rien n'est choisi. |
| Git : les noms avec accent ou espace sont illisibles et leurs actions échouent. Reproduit. | `git-service.ts:255` | `git status -z`. |
| Git : « Annuler les modifications » supprime un fichier nouveau, contre ce que dit la question. | `git-service.ts:363` | Une question propre à ce cas. |
| T3 Code : une installation ratée est annoncée réussie ; un serveur distant est bloqué par le navigateur (à confirmer). | `t3code-store.ts:511`, `T3CodeApp.tsx:44` | Lire le vrai code de sortie ; ouvrir dans un onglet. |

### Bureau et accessibilité

| Défaut | Où | Correction |
|---|---|---|
| Ctrl+1 à 4 et ⌘0 à 9 ne marchent pas sur un clavier français ; ⌘0 à 9 est affiché hors Mac, où il n'existe pas. | `Desktop.tsx:714`, `:748` | `e.code` ; afficher le raccourci du système. |
| Aucun raccourci du bureau ne passe quand le terminal a le focus. | `KittyTerminalPane.tsx:712` | Laisser passer une courte liste. |
| Le zoom de la page est interdit (Android). Relevé par axe-core. | `index.html:7` | Retirer `maximum-scale` et `user-scalable`. |
| Le bureau classique est inutilisable au clavier ou avec un lecteur d'écran : aucun rôle ni nom pour plus de 130 boutons. axe-core ne le voit pas. | `WindowFrame`, `Dock`, `TopBar`… | Réutiliser les panneaux et menus d'Horizon. |
| La commande vocale ne comprend pas « Ouvre l'éditeur », son propre exemple ; elle est absente d'Horizon et du téléphone. | `voice-os.ts:48`, `:67` | Comparer sans accents, avec les noms réels des apps. |
| « Moins d'animations » n'arrête ni le fond animé, ni les particules, ni la 3D. | `webgpu-backdrop.ts:243`, `OsEyeCandyLayer.tsx:108` | Un seul test, consulté partout. |
| Si la carte graphique redémarre, le terminal se fige ; le secours ne peut pas prendre le relais. | `webgpu-terminal.ts:338` | Écouter `device.lost`, remplacer le canevas. |
| Quitter la 3D laisse aux fenêtres leur taille de 3D. À confirmer. | `ThreeDesktop3d.tsx:1805` | Remettre la taille d'origine. |
| Activer la 3D sur un téléphone casse la disposition. | `Desktop.tsx:365` | La refuser, avec un message. |
| Fermer une app Linux depuis le dock classique la laisse tourner. | `wm-store.ts:1279` | Passer par `closeWindow`. |

### Applications

| Défaut | Où | Correction |
|---|---|---|
| Terminal : Alt+T, Alt+W, Alt+D et Ctrl+Maj+F, annoncés, ne répondent pas pendant la frappe. | `KittyTerminalPane.tsx:717` | Les traiter avant Linux, avec `e.code`. |
| Terminal : coller au clavier exécute chaque ligne aussitôt ; le menu, lui, protège le collage. | `KittyTerminalPane.tsx:699` | Appeler la même fonction. |
| Terminal : changer « dessiné par la carte graphique » ferme toutes les sessions, agents compris. | `KittyTerminalPane.tsx:675` | Séparer l'affichage de la session. |
| Éditeur : ⌘F puis Entrée peut remplacer le mot trouvé par une ligne vide (à confirmer), et saute le premier résultat. | `CodeIdeApp.tsx:1068` | `preventDefault`, garder le focus. |
| Éditeur : un fichier fermé ne se rouvre pas depuis Fichiers. | `CodeIdeApp.tsx:385` | Numéroter les demandes. |
| Éditeur : « Lancer ce fichier » n'écrit rien si le terminal était caché, et lance la version non enregistrée. | `CodeIdeApp.tsx:752` | Attendre le terminal ; enregistrer d'abord. |
| Éditeur : « Tout » remplacer déforme les textes contenant `$`. Reproduit. | `CodeIdeApp.tsx:541` | Remplacer par une fonction. |
| Fichiers : déposer sur un dossier crée un doublon à côté. | `FileExplorerApp.tsx:595` | Une cible par dossier. |
| Les liens vers des dossiers s'ouvrent comme des fichiers. | `fs-service.ts:69` | `ls -L`. |
| La marque « modifié » manque dans les sous-dossiers d'un projet Git. Reproduit. | `fs-service.ts:89` | Retirer `--show-prefix`. |
| Preuves, microML, Carnet : choisir un exemple ou ouvrir un fichier remplace son propre texte sans question. | `ProofStudioApp.tsx:391`, `NotebookApp.tsx:806` | Demander, comme pour les modèles du Carnet. |
| Carnet : le fichier `.ipynb` exporté perd ses retours à la ligne. | `NotebookApp.tsx:479` | Garder `\n` à chaque ligne. |
| Réglages Rune : courbes inventées jusqu'au premier relevé, sous la mention « LIVE ». | `rune-apps/…/lib.rs:228` | Courbes vides. |
| Équipe d'agents : « au travail » alors que rien n'est parti ; après un redémarrage, la mission est tapée dans le shell. | `AgentSwarmApp.tsx:29` | Suivre l'état de Linux. |
| Bases de données : un fichier illisible affiche les tables du précédent ; résultats coupés à 500 lignes sans le dire. | `DatabaseStudioApp.tsx:66` | Vider, montrer l'erreur, signaler la coupure. |
| Automatisations : « terminée » en vert même après un échec. | `AutomationsApp.tsx:178` | Notifier selon le résultat. |
| Navigateur : un seul message pour toutes les erreurs. | `PreviewBrowserApp.tsx:388` | Montrer la vraie cause. |
| Notes : un enregistrement raté au changement de note est muet. | `NotesStudioApp.tsx:329` | Rester sur la note et prévenir. |
| Serveurs : « Voir » ouvre 3000 pour tout projet, même Vite sur 5173. | `ServiceRunnerApp.tsx:226` | Utiliser les ports détectés. |

### API et personnalisation

| Défaut | Où | Correction |
|---|---|---|
| « Apparence d'origine » laisse tourner scripts et liaisons, qui remettent les effets. | `ModStudioApp.tsx:529` | Appeler aussi `reactiveEngine.resetAll()`. |
| N'importe quel fichier JSON est accepté comme apparence. | `mod-store.ts:3224` | Vérifier `schema` et les types. |
| Le guide livré aux agents cite 13 bureaux et des thèmes qui n'existent pas ; `theme.set` répond « ok » sans rien faire. | `builtin-agent-skills.ts:13`, `agent-os-api.ts:2190` | Produire ces listes depuis le code ; refuser l'inconnu. |
| `mod.install` répond « installé » sans rien installer pour cinq types sur six. | `agent-os-api.ts:2561` | Se limiter au CSS, et le dire. |
| Mini-app : un appel long échoue à 30 s alors que l'action continue ; on recommence une publication en cours. | `app-sdk.ts:88` | Pas de délai pour ces méthodes. |
| Un serveur ajouté par un agent peut effacer la liste affichée, ou l'inverse. | `agent-os-api.ts:2354` | Un état partagé. |
| `osctl call` sans JSON peut attendre sans fin. À confirmer. | `agent-os-api.ts:3215` | Ne lire l'entrée qu'avec `-`. |
| La sortie d'une automatisation est gardée sans limite et peut remplir le stockage du bureau. | `workflows-store.ts:216` | Garder les 20 derniers Kio. |

### Construction et tests

| Défaut | Où | Correction |
|---|---|---|
| Rien n'est vérifié sur une pull request ; une erreur se découvre après la fusion et bloque les déploiements suivants. | `deploy-pages.yml:3` | Un workflow `pull_request` : types, tests, construction. |
| Aucun test pour les parties qui perdent des données : `fs-service`, `host-mount`, Éditeur, Fichiers, `git-service`, automatisations. | `test/` | Commencer par `fs-service` et `host-mount`. |
| Le site est à 6 Mo de la limite annoncée par GitHub ; l'image grossit avec chaque nouvelle version des outils. | `build-debian-dev.sh` | Sortir T3 Code (170 Mo, hors service) ou le démineur de paquets ; fixer les versions. |
| **Pas de fichier de licence** : sans lui, personne n'a le droit de réutiliser le code. | racine | Choisir une licence. |

---

## Faible

**Performances.** Mécanismes réels, coût faible d'après les [mesures](#mesures), à revoir pour les téléphones.

- Chaque changement dans une fenêtre recopie tout son contenu pour les agents, même sans agent (`window-automation.ts:56`). À ne calculer qu'à la demande.
- Une boucle compte les images en permanence, et une trentaine de variables CSS sont réécrites chaque seconde (`reactive-mod-engine.ts:1076`, `:1006`).
- `useWm()` rend tout l'état du bureau : un message affiché redessine 40 composants (`wm-store.ts:2061`). Ajouter un sélecteur, comme `useVm`.
- Déplacer un widget réécrit 90 Ko de stockage à chaque mouvement (`mod-store.ts:2836`).
- Le fond animé, la 3D et les terminaux cachés dessinent même quand rien n'est visible (`ThreeDesktop3d.tsx:1767`, `webgpu-terminal.ts:485`).
- Les textures 3D restent en mémoire après le retour en 2D, environ 64 Mo par ciel (`ThreeDesktop3d.tsx:92`).
- `system.syncDisk`, `git status` et la lecture d'état de l'app Git lancent jusqu'à sept shells à la suite (`git-service.ts:232`) ; une grosse différence est affichée sans limite.

**Machine et stockage**

- La mémoire affichée est celle demandée, pas celle obtenue (`vm-service.ts:767`).
- Deux onglets en veille se remplacent l'un l'autre (`session-store.ts:82`).
- Le profil enregistré ne contient pas l'apparence qu'il annonce (`os-backup.ts:5`).
- « Oublier les comptes » laisse l'identité Tailscale (`Advanced.tsx:68`).

**Forge, Git et Catalogue**

- Les commits gardent l'identité « unkernelOS » jusqu'au redémarrage suivant la connexion GitHub (`forge-store.ts:205`).
- Supprimer un projet promet une copie GitHub qui peut être ancienne (`ForgeApp.tsx:260`).
- « Réessayer » après « Réparer » perd l'erreur à réparer (`Conversation.tsx:237`).
- L'app Git montre l'adresse du projet précédent, et « Copier » échoue dans le dossier de départ (`GitApp.tsx:81`, `:284`).
- « Outils à installer » échoue si le Catalogue installe déjà (`toolchain-service.ts:67`).
- Des messages en anglais, qui citent des boutons disparus (`git-service.ts:434`, `github-auth-service.ts:343`).
- Une « plateforme de réservation » est prise pour un jeu (`templates.ts:560`) ; « 1 min 60 s ».
- Les messages WebSocket en plusieurs morceaux sont perdus dans l'aperçu (`preview-service.ts:453`).
- Les pourcentages de quota de T3 Code sont inventés (`t3code-store.ts:242`).

**Bureau**

- « Revenir à Horizon » recouvre les apps du bureau classique (`Desktop.tsx:839`).
- Les raccourcis agissent derrière l'écran masqué ; plusieurs panneaux peuvent se superposer (`Desktop.tsx`).
- Téléphone : le geste retour ignore le presse-papiers et la fenêtre GitHub (`PhoneShell.tsx:22`) ; l'après-midi, le soleil passe derrière le champ de l'accueil et gêne la lecture.
- « Reprendre » un espace enregistré rend un ordre de fenêtres faux ; déplacer une fenêtre vers un autre espace dérègle la disposition (`wm-store.ts:995`, `:1668`).
- Clic droit pour coller dans le champ de l'accueil : le menu du bureau s'ouvre (`Desktop.tsx:779`).
- Des boutons de moins de 44 px sur tablette (`horizon.css:988`, `:1097`).
- « Redémarrer Linux » sans confirmation (`CommandPalette.tsx:108`).
- Le sélecteur Alt+Tab reste affiché si la page perd le focus (`WindowSwitcherHud.tsx:32`).
- Des réglages sans effet : « Le paysage 3D suit la souris », la vitesse des animations dans Horizon (`ModStudioApp.tsx:221`).
- Le terminal mélange des caractères quand sa table est pleine (`webgpu-terminal.ts:444`).
- Des textes anglais, surtout dans le bureau classique : « All Apps », « Active Workspace », « Mission Control », « Welcome to unkernelOS AAA WebOS ».

**Applications**

- Moniteur : « Mémoire » et « Disque » ne disent pas ce qu'on croit (`SystemMonitorApp.tsx:37`).
- Boîte à outils : `#fff` donne du jaune (`dev-tools.ts:22`). Reproduit.
- Terminal : la molette ne défile pas dans `less` ou `git log` ; la sélection glisse quand du texte arrive.
- Éditeur : un résultat de recherche n'ouvre pas la bonne ligne (`CodeIdeApp.tsx:1014`).
- Musique : ouvrir un son depuis Fichiers l'ajoute sans le lire, et en double (`mp3-player.ts:298`).
- Images et sons : clavier pensé pour QWERTY (`ShaderSynthApp.tsx:427`).
- Preuves : le récit n'est pas utilisable au clavier (`StoryView.tsx:135`) ; l'app mélange « tu » et « vous ».
- Trafic réseau : renvoyer une grosse requête envoie un contenu coupé (`preview-service.ts:162`).
- Supprimer tous les exemples d'une liste les fait revenir (`ServiceRunnerApp.tsx:55`).

**API et personnalisation**

- « Enregistrer mon bureau actuel » oublie les animations de fenêtres (`mod-store.ts:3141`).
- Des mesures inventées : la courbe du widget « Cours », la météo à 18 °C sans source (`mod-store.ts:1200`, `reactive-mod-engine.ts:810`).
- `linux.ram` poussée seule arrête toutes les mesures (`reactive-mod-engine.ts:1113`).
- Un élément livré, supprimé par l'API, revient au rechargement.
- Le serveur MCP ne répond pas à `ping` et traite un message à la fois (`agent-os-api.ts:3137`).
- Un `~/.claude.json` illisible est remplacé au lieu d'être laissé (`agent-os-api.ts:3387`).

### Propreté du code

- **Deux chemins de publication**, l'un protégé et testé (Forge), l'autre non (app Git) : C2 et E10 viennent de là.
- **L'API est décrite à quatre endroits** (schéma, permissions, noms, `switch`) sans rien pour vérifier leur accord. Sortir le schéma dans un fichier sans import simplifierait aussi `gen-api-docs.ts`.
- En double : l'installation de T3 Code, la lecture par plages des deux serveurs, trois tables d'icônes, `sq()` dans 15 fichiers.
- Sans usage : `PreviewError`, `SettingsError`, `horizonDrawerId`, `T3CodeStore.setPort`, le pont X11, `--vvh`, et 67 exports qui n'ont pas besoin de l'être (`knip`).
- `agent-os-api.ts` (3 519 lignes) et `mod-store.ts` (3 282) gagneraient à être découpés.
- À mettre à jour : `effect` 4, `lucide-react` 1, TypeScript 7 et `@xterm/headless` 6 sont des versions majeures, à traiter une par une. Le reste est mineur.

## Ce qui n'a pas été vérifié

- Un vrai téléphone ou une vraie tablette, un lecteur d'écran, Safari et Firefox.
- La caméra, le micro, l'USB, le port série, le Bluetooth, Tailscale.
- Les 29 applications du Catalogue une par une ; SuperTuxKart jamais.
- Pi avec une vraie clé, et le Companion macOS en marche.
- La consommation sur batterie.
