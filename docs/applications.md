# Les applications

33 apps sont livrées avec unkernelOS. Ouvrez-les depuis le dock, avec F4, en les cherchant (⌘K ou Ctrl+K), ou par l'adresse : `?app=notes`.

Pour ajouter des programmes Linux comme Firefox ou GIMP, voir [Linux](linux.md#applications-linux).

## Créer

**Forge** (`forge`) : d'une idée à une app en ligne. [Son guide](forge.md).

**Studio d'agents** (`agent-studio`) : Claude Code, Codex, Antigravity, Grok Build ou Pi dans un vrai terminal, sur le projet choisi. Modèle, effort et autorisations au choix ; « Reprendre » continue la dernière conversation ; « Commande exacte » montre ce qui est lancé.

**Équipe d'agents** (`agent-swarm`) : plusieurs agents côte à côte sur le même dossier, une mission envoyée à tous, un tableau de tâches. Rien n'est gardé après un rechargement, et fermer la fenêtre arrête les agents.

**T3 Code** (`t3-code`) : tableau de bord pour plusieurs agents. **Il ne démarre pas dans la version actuelle** ([défaut E4](AUDIT.md#e4)).

**Tableau blanc** (`whiteboard`) : crayon, flèches, formes, texte, gomme ; export en image. Un seul tableau, sans zoom ni déplacement des tracés.

## Au quotidien

**Fichiers** (`explorer`)
- Un clic ouvre : images et texte sur place, sons dans Musique, vidéos et PDF dans Médias, carnets dans le Carnet.
- « Ajouter » envoie des fichiers de votre ordinateur, crée fichier ou dossier, ou relie un dossier de l'ordinateur (Chrome et Edge). Lisez d'abord [l'avertissement sur les dossiers partagés](linux.md#un-dossier-de-votre-ordinateur).
- F2 renomme, Suppr supprime après une question. Il n'y a **pas de corbeille**.
- Si un nom est déjà pris, l'app refuse ou demande « Remplacer ? ». Un fichier caché, comme `.env`, compte aussi.

**Notes** (`notes`) : des fichiers Markdown dans `~/notes`, enregistrés tout seuls une seconde après la frappe. Aperçu à côté, cases à cocher cliquables. La recherche porte sur les titres.

**Navigateur** (`preview`) : affiche les serveurs qui tournent dans Linux ; tapez `:3000`. Les sites web s'ouvrent dans un onglet normal, sauf avec le [Companion macOS](../companion/README.md), qui les affiche dans la fenêtre. ⌘/Ctrl+L va à l'adresse, ⌘/Ctrl+R recharge.

**Musique** (`music`) : MP3, WAV, OGG, M4A, FLAC, depuis votre ordinateur, Linux ou une adresse web. La bibliothèque reste dans le navigateur. [Guide](sonora.md).

**Médias** (`media-studio`) : images, vidéos et PDF ; enregistrement de l'écran ou de la caméra ; minuteur. Fermer la fenêtre perd un enregistrement en cours.

**Catalogue** (`app-store`) : applications Linux, modèles de projet, petites apps, langages. Relancer un modèle déjà créé **efface vos changements** ([défaut E6](AUDIT.md#e6)).

## Développer

**Terminal** (`terminal`)
- Onglets, deux terminaux côte à côte, recherche dans la sortie (⌘F), commandes utiles en un clic.
- Copier : ⌘C ou Ctrl+Maj+C. Coller : ⌘V, Ctrl+Maj+V ou clic droit. **Préférez le clic droit pour coller plusieurs lignes** : au clavier, chaque ligne s'exécute aussitôt.
- « Voir l'app » apparaît quand un serveur démarre.
- Les sessions reviennent après un rechargement de page si Linux était en veille.
- Alt+T, Alt+W et Alt+D sont annoncés mais [ne répondent pas pendant la frappe](AUDIT.md#applications).

**Éditeur** (`ide`)
- Couleurs de syntaxe, onglets, terminal intégré, recherche dans le fichier et le projet. Pas de complétion ni d'erreurs en direct : pour cela, installez Zed ou Neovim depuis le Catalogue.
- ⌘/Ctrl+S enregistre, +Maj+S enregistre tout, +P ouvre un fichier, +F cherche et remplace.
- **Aucun enregistrement automatique.** Un point « ● » marque ce qui n'est pas enregistré.
- « Lancer ce fichier » lance la version enregistrée.

**Git** (`git`) : versions, branches, envoi et réception avec GitHub. « Mettre en ligne » envoie le projet vers son propre dépôt, sans jamais réécrire son historique, et s'arrête si une clé ou un `.env` s'y trouve. Pour une app créée avec Forge, publiez avec Forge.

**Serveurs** (`services`) : lance vos commandes et montre leur journal. Un serveur ne redémarre pas seul après un redémarrage de Linux.

**Bases de données** (`database`) : SQLite, avec ⌘/Ctrl+Entrée pour exécuter et un export JSON ou CSV. 500 lignes au plus par résultat, export compris, sans que l'écran le dise.

**Requêtes web** (`api-client`) : tester une API depuis le navigateur ou depuis Linux. Effacez le jeton avant de changer de site : il [reste joint](AUDIT.md#e19) à la requête suivante.

**Trafic réseau** (`network-inspector`) : les requêtes passées par le Navigateur et Requêtes web ; pas celles d'un terminal.

**Boîte à outils** (`dev-utils`) : JSON, comparaison de textes, expressions régulières, dates, cron, couleurs, Base64, JWT, UUID et empreintes. Tout se calcule dans la page.

**Automatisations** (`automations`) : des commandes à la demande, à intervalle régulier ou quand un serveur démarre, tant que la page est ouverte. Choisissez un intervalle **plus long que la tâche**, sinon elle [se lance plusieurs fois en même temps](AUDIT.md#e14). L'onglet « Mini-apps » ajoute les vôtres.

**Carnet de calcul** (`notebook`) : texte, Python, Bash, SQL, TypeScript, Rust, OCaml, microML et Poule, avec graphiques et tableaux. **Chaque cellule est un programme à part** : une variable ne passe pas à la suivante. Maj+Entrée exécute.

## Système

**Réglages** (`settings`), **Personnalisation** (`mod-studio`) : voir [Linux](linux.md) et [Personnaliser](personnaliser.md).

**Processus** (`processes`) : ce qui tourne, avec processeur et mémoire réels ; « Arrêter » puis « Forcer ».

**Moniteur** (`monitor`) : durée, mémoire donnée à la machine, journal du noyau. Pour la charge, ouvrez Processus.

**Écran Linux** (`screen`) : l'écran de la machine et les fenêtres des programmes graphiques. Maj+Échap rend le clavier.

**Outils à installer** (`toolchain`) : 17 langages et outils ; presque tous sont déjà là.

**Pont des agents** (`agent-api`) : ce que les agents ont fait, ce qu'ils ont le droit de faire. Voir [API et agents](api.md).

## Laboratoire

**Preuves** (`proof-studio`) : démontrer pas à pas avec le vérificateur Poule. Onze séries d'exemples, de « Socrate est mortel » à la logique modale, un arbre de preuve, et un **récit** en français de chaque démonstration. Dans « Vocabulaire du récit », vous dites comment lire vos symboles. Les boutons ∀, ∃, ¬ et ⊥ insèrent une écriture que Poule refuse ([défaut E17](AUDIT.md#e17)) : écrivez `forall (x : T). …`, `exists (x : T). …`, `A -> Bottom`. Choisir un exemple remplace votre texte ; enregistrez-le avant.

**microML** (`microml`) : suivre, étape par étape, la compilation d'un petit langage proche d'OCaml jusqu'au C.

**Images et sons** (`shader-synth`) : effets WGSL modifiables en direct et petit synthétiseur.

**Fenêtre 3D** (`gl-window`) : s'ouvre seule quand un programme Linux affiche de la 3D.

**Réglages Rune** (`rune-settings`) : les réglages dans une app écrite en Rust. Ses courbes sont **inventées** pendant les premières secondes, et sa courbe « GPU » n'est pas une charge réelle.
