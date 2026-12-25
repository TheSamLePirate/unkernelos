# Forge : créer et publier une application

Forge transforme une phrase en application, avec l'IA de votre choix, dans un vrai projet que vous possédez : des fichiers ordinaires et un historique Git.

## Commencer un projet

**Depuis une idée.** Écrivez-la à l'accueil du bureau ou dans Forge. « Type choisi tout seul » devine le genre de projet ; le menu permet de le fixer.

**Depuis un modèle.**

| Modèle | Pour | Se publie en site |
|---|---|---|
| Site web | une page pour vous, un projet, une association | oui |
| Jeu | un petit jeu au clavier et au doigt | oui |
| Application | un outil interactif qui garde vos données (React) | oui |
| Serveur Bun | une API et sa base SQLite | non, code seulement |
| Serveur Node | un serveur HTTP sans dépendance | non, code seulement |
| Page blanche | partir de presque rien | oui |

Seul « Application » a besoin d'Internet à la création, pour télécharger React.

**Depuis GitHub.** « Importer de GitHub » : cherchez parmi vos dépôts ou collez une adresse. Pour un dépôt qui n'est pas à vous, Forge demande votre accord avant de lancer l'app.

> **Attention.** Tant que vous n'avez pas répondu, ni l'aperçu, ni l'IA, ni la publication ne touchent au projet. Après votre accord, son code tourne [à part](#à-part-du-reste), mais l'IA peut suivre des instructions que son auteur y aurait laissées, et dépenser votre forfait. Cela vaut aussi pour un dépôt cloné depuis le terminal.

Forge montre tous les dossiers de `~/workspace`, y compris ceux créés dans un terminal ou depuis le Catalogue.

## Connecter une IA

Forge travaille avec **Claude Code, Codex, Antigravity, Grok Build ou Pi**, au choix :

| Vous avez | L'agent | Coût |
|---|---|---|
| un abonnement Claude Pro ou Max | Claude Code | votre forfait |
| un forfait ChatGPT avec Codex | Codex, ou Pi | votre forfait |
| un compte Google | Antigravity | votre forfait |
| un forfait SuperGrok, X Premium+ ou Grok Build | Grok Build | votre forfait |
| GitHub Copilot | Pi | votre forfait |
| une clé Anthropic, OpenAI, Gemini ou xAI | l'agent de cet éditeur, ou Pi | à l'usage |
| une clé OpenRouter | Pi | à l'usage |

Le bouton au petit robot, sous la zone de texte, choisit l'agent, son modèle et son effort. Tout le détail est dans [Les agents de code](agents.md) : connexions, modèles, versions, mises à jour.

Dans Forge, l'agent travaille **sans demander d'autorisation**, mais seulement dans le dossier du projet, sauf si vous lui [ouvrez tout Linux](#ouvrir-tout-linux-à-un-projet).

## À part du reste

Chaque projet tourne dans une **cage** : l'app en aperçu, ses paquets, sa construction et l'agent. Dans la cage :

| Un projet peut | Il ne peut pas |
|---|---|
| lire et changer ses propres fichiers | voir vos autres projets, vos notes, un dossier relié de votre ordinateur |
| utiliser Internet et les serveurs de la machine | lire vos clés et votre jeton GitHub |
| lancer Bun, Node, Python, Git | utiliser `sudo`, `osctl` ou le bureau, voir les autres programmes |

- **L'agent reçoit une seule clé, ou un seul compte** : celui de l'IA qu'il utilise, le temps de la demande. Un paquet installé pendant qu'il travaille pourrait la lire : mettez-lui un plafond de dépense.
- **Un paquet système manque ?** Installez-le vous-même, avec `sudo apt install` dans le Terminal ou depuis le Catalogue : le projet le verra. Ou laissez l'agent le faire en lui ouvrant tout Linux.
- **Seul Forge utilise la cage.** Le même projet lancé depuis le Terminal, Serveurs ou T3 Code a tous vos droits.
- L'app en aperçu s'affiche depuis `apercu.samlepirate.org`, une adresse à elle, d'où elle ne peut pas atteindre le bureau. `SharedArrayBuffer` y manque, comme sur GitHub Pages.

### Ouvrir tout Linux à un projet

Le bouton **À part**, sous la conversation, dit ce que l'agent peut toucher. Cliquez dessus, puis « Ouvrir tout Linux » : il devient **Tout Linux**, pour ce projet seulement, jusqu'à ce que vous reveniez en arrière.

L'agent et l'app ont alors tous vos droits dans la machine : `sudo`, `apt`, vos autres projets, vos clés, votre compte GitHub, le bureau avec `osctl`, un dossier relié de votre ordinateur. L'agent ne demande toujours rien avant d'agir.

- **Sauvegardez d'abord** ce qui compte ([comment](linux.md#sauvegarder)). « Versions » ne remet en place que les fichiers du projet, pas le reste de la machine.
- **Évitez-le pour le projet de quelqu'un d'autre** : son code aurait les mêmes droits.
- **Remettre à part** arrête ce qui tournait, mais ne défait pas ce qui a été installé ou changé. L'agent oublie alors ce qui s'est dit avec tous les droits, car il a pu y lire des clés.
- La publication, sa construction et Git restent à part dans les deux modes.

## Travailler avec l'agent

- Une demande à la fois. Vous pouvez fermer Forge ou recharger la page : l'agent continue tant que Linux tourne.
- Ses actions s'affichent en clair (« Écrit », « Modifie », « Exécute »…) et s'ouvrent pour voir le détail.
- Le bouton carré l'arrête. Ce qu'il a déjà écrit est gardé.
- **Montrer** joint à votre demande l'élément touché dans l'aperçu.
- **Réparer** lui envoie les erreurs de l'app.

**Versions.** Chaque demande crée une version, qui est un commit Git. « Revenir ici » remet les fichiers dans cet état et ajoute une version : vous pouvez revenir du retour. Ne le faites pas pendant que l'agent travaille. Un dossier qui n'a pas d'historique Git, comme un modèle du Catalogue, n'a [pas de versions](AUDIT.md#e9).

**Aperçu.** Vue ordinateur ou téléphone, rechargement, ouverture dans un onglet (tant que la page d'unkernelOS reste ouverte). Forge lance le script `dev` du projet, sinon `start`, sinon son `index.html`. L'app a deux minutes pour répondre, installation des dépendances comprise.

## Publier

1. Forge vérifie le projet et y cherche des clés secrètes.
2. Il construit l'app et cherche encore dans le résultat.
3. Il crée le dépôt GitHub et y envoie votre historique.
4. Il envoie le site sur la branche `gh-pages` et attend que GitHub l'ait construit.

Vous obtenez l'adresse, un code QR et un lien à partager. « Mettre à jour » n'envoie ensuite que les changements. Un domaine personnel configuré sur GitHub est conservé.

**Le nom et la visibilité sont définitifs dans Forge** : un projet publié « Moi seulement » [ne peut plus y devenir un site](AUDIT.md#forge-git-et-catalogue).

**Apps avec serveur.** GitHub Pages n'héberge que des pages. Forge envoie donc seulement le code.

> **Avec le modèle Serveur Bun**, Forge peut proposer « Mettre en ligne » après un retour à l'accueil. Le site publié ne marchera pas ([défaut E5](AUDIT.md#e5)).

**Ce que la recherche de clés reconnaît** : les clés Anthropic, OpenAI, OpenRouter, Google, GitHub, AWS, Slack, Tailscale et Stripe, les clés privées, et celles que vous avez enregistrées dans unkernelOS. **Elle ne voit pas** un mot de passe ordinaire, ni un fichier `.env` que votre projet importé n'ignorerait pas. Vérifiez avant de publier.

## Les messages

| Message | Que faire |
|---|---|
| … n'a plus accès à son compte. | « Reconnecter », ou choisir un autre agent. |
| La limite de votre compte … est atteinte. | Attendre, ou choisir un autre agent. |
| … n'arrive pas à joindre son IA, et réessaie | Attendre un peu. Si cela dure, l'arrêter et vérifier « Réglages → Réseau », ou votre limite d'utilisation. |
| … n'a pas pu être installé. | Lire la suite du message : disque plein, réseau. Puis renvoyer la demande. |
| L'agent n'arrive pas à joindre l'IA. | Vérifier « Réglages → Réseau », puis « Réessayer ». |
| L'app ne démarre pas. | « Demander à l'agent de réparer », ou « Réessayer ». |
| Rien à lancer : il manque un index.html… | Le projet n'a ni page ni script `dev`. |
| Une clé secrète se trouve dans le projet. | « Demander à l'agent de la retirer ». Si elle a déjà été publiée, révoquez-la. |
| Vous avez déjà un dépôt « … ». | Choisir un autre nom. |
| Le dépôt … contient des changements que ce projet n'a pas. | Les récupérer dans l'app Git (« Recevoir »), ou choisir un autre nom. |
| Ce dépôt a déjà un site, fait ailleurs. | « Remplacer ce site » seulement si c'est voulu. |
| Votre formule GitHub ne met pas en ligne les dépôts privés. | Rendre le dépôt public. |
| Votre jeton GitHub n'a pas les droits nécessaires. | Refaire le jeton avec l'accès `repo`. Peut aussi vouloir dire que GitHub limite vos appels : réessayez dans une heure. |

## Où sont les fichiers

| Chemin dans Linux | Contenu |
|---|---|
| `~/workspace/<projet>/` | le projet, dépôt Git, branche `main` |
| `~/workspace/<projet>/AGENTS.md` | les consignes données à l'agent ; vous pouvez les changer |
| `~/.forge/<projet>/` | conversation, journal de l'aperçu, réglages du projet, et ce que sa cage garde (`home/`) |

« Voir le code », « Ouvrir un terminal » et « Voir les fichiers » sont dans le menu ⋯ du projet. Supprimer un projet efface ces dossiers, mais jamais le dépôt GitHub.

## Lien direct

`https://os.samlepirate.org/?app=forge&prompt=Un%20quiz%20sur%20les%20oiseaux` ouvre Forge avec l'idée déjà écrite. Elle n'est jamais envoyée toute seule.
