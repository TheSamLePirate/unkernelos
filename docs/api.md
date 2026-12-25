# API et agents

Tout ce que fait le bureau passe par une seule liste de **113 méthodes**. Un agent, un script ou une page les appelle de la même façon. Leur liste complète est dans la [référence](api-reference.md).

## Depuis Linux : `osctl`

`osctl` est là dès que Linux tourne.

```bash
osctl info                                   # état de la machine et du bureau
osctl open notes                             # ouvrir une app
osctl edit src/main.ts                       # ouvrir un fichier dans l'Éditeur
osctl preview 3000                           # voir un serveur
osctl notify "Terminé" "Le site est prêt" success
osctl ask "Quel nom donner au projet ?"      # poser une question à la personne
osctl call theme.set '{"osTheme":"nordic-frost"}'
osctl schema | jq '.[].method'               # tout ce qui existe
```

| Commande | Équivaut à |
|---|---|
| `osctl call <méthode> [json]` | n'importe quelle méthode |
| `apps`, `windows`, `open`, `close`, `tile` | `wm.*` |
| `workspace`, `edit`, `preview` | projet, fichier, aperçu |
| `notify`, `ask`, `confirm`, `speak`, `url` | parler à la personne |
| `clip-get`, `clip-set`, `download` | presse-papiers, téléchargement |
| `theme`, `deploy-pages`, `mcp` | apparence, publication, serveur MCP |

`pbcopy`, `pbpaste`, `os-notify`, `os-download` et `os-open` existent aussi.

**Dans un script** : `osctl confirm` se termine avec le code 0 même si la réponse est non ; lisez `confirmed` dans le JSON. Donnez toujours le JSON en argument (`'{}'` s'il est vide) : sans lui, `osctl call` attend l'entrée standard et peut ne jamais finir.

> `osctl deploy-pages` et `github.deployPages` suivent la même voie que l'app Git. Ils s'arrêtent si le dépôt GitHub de ce nom n'est pas celui du projet, ou si une clé se trouve dans les fichiers.

## Depuis un agent : MCP

Claude Code est configuré tout seul dans Linux. Pour un autre agent :

```json
{ "mcpServers": { "unkernelos": { "command": "osctl", "args": ["mcp"] } } }
```

Chaque méthode devient un outil, avec `_` à la place des points : `guest.fs.read` → `guest_fs_read`. Les messages sont traités un par un : une question posée à la personne retient les suivants.

Pour un agent installé **sur votre Mac**, passez par le [Companion](../companion/README.md).

Au démarrage, unkernelOS écrit pour les agents : `~/.unkernelos/AGENT_OS_API.md`, un bloc délimité dans `~/CLAUDE.md` et `~/AGENTS.md` (le reste de ces fichiers est respecté), et trois savoir-faire `unkernelos-*` dans `~/.claude/skills`, `~/.pi/agent/skills` et `~/.agents/skills`. Ces trois dossiers sont **réécrits à chaque démarrage**.

## Depuis la page : JavaScript

```js
await unkernelOS.call("guest.exec", { script: "uname -a", timeoutMs: 20000 });
unkernelOS.methods();   // les noms
unkernelOS.schema();    // les paramètres
unkernelOS.history();   // les 100 derniers appels
```

L'objet existe après le premier démarrage de Linux. Une erreur est une `Error` avec un message, sans code. Les paramètres ne sont **pas** vérifiés contre le schéma : une valeur inconnue peut être ignorée en silence.

Une [mini-app](app-sdk.md) reçoit un objet du même nom, réduit à `call` et `app`.

## Limites

| Méthode | Limite |
|---|---|
| `guest.exec` | `timeoutMs` de 1 à 60 s, 15 s au départ ; 128 Kio par sortie. Au-delà, lancez en arrière-plan |
| `guest.fs.read`, `write` | 256 Kio par appel ; `offset` pour la suite ; `write` remplace le fichier |
| `guest.fs.list` | 1 000 entrées |
| `guest.fs.*` | chemins absolus ; `remove` efface aussi le contenu d'un dossier |
| `system.screenshot` | la première image dessinée par la carte graphique, **pas** le bureau |
| `mod.install` | CSS seulement |
| `config.set` | une valeur invalide est acceptée, puis **remet tous les réglages à zéro** au rechargement ([défaut E15](AUDIT.md#e15)) |

`theme.set` accepte les thèmes `obsidian-aurora`, `liquid-glass`, `cyberpunk-neon`, `nordic-frost`, `warm-amber`, et les fonds `aurora`, `liquid-prism`, `cyber-grid`, `nordic-borealis`, `solar-ember`.

## Piloter une fenêtre

1. `horizon.sessions` liste les fenêtres, leurs actions et leur révision.
2. `horizon.session.read` donne l'état d'une fenêtre et son tiroir.
3. `horizon.session.action` agit, avec la `revision` lue et un `requestId` unique.

```bash
osctl call horizon.session.action '{"windowId":"music-…","action":"pause","expectedRevision":"…","requestId":"r1","args":{}}'
```

`REVISION_CONFLICT` veut dire que la fenêtre a changé : relisez-la. Un même `requestId` n'est jamais rejoué. Toutes les fenêtres acceptent au moins `ui.activate`, `ui.input` et `ui.scroll`.

La personne décide dans le tiroir de chaque fenêtre. Elle peut couper l'accès, ou en donner un limité à certaines actions, pour 15 minutes.

## Permissions

« Pont des agents → Accès des agents » :

| Réglage | Effet |
|---|---|
| Tout permettre (au départ) | aucun contrôle |
| Demander pour l'essentiel | une question avant toute méthode marquée « accord » dans la [référence](api-reference.md) : lancer, installer, effacer, publier. La demande est montrée en entier |
| Lecture seule | seules les méthodes marquées « lecture » passent |

Ce filtre concerne `osctl`, MCP, le Companion et les mini-apps. Une **mini-app** demande en plus votre accord, une fois, avant de lire vos fichiers ou d'agir, même avec « Tout permettre » ; la réponse vaut jusqu'au rechargement de la page. Il ne s'applique ni aux scripts de personnalisation, ni à ce qu'un agent fait dans Linux avec son propre terminal. C'est un garde-fou contre les erreurs, pas une défense contre un programme hostile.

Le « Journal » garde les 100 derniers appels, jusqu'au rechargement.

## Ajouter une méthode

Dans `src/core/agent-os-api.ts` : une entrée de `AGENT_OS_SCHEMA`, un `case` de `dispatchOsAction`. Sans classement, elle demande un accord ; si elle ne fait que lire, ou ne peut rien abîmer, ajoutez-la à `READ_METHODS` ou `HARMLESS_METHODS` dans `src/core/agent-permissions.ts`. Puis son nom en français dans `src/components/apps/shared/agent-actions.ts`, et `bun run docs:api`.
