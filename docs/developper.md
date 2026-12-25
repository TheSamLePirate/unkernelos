# Développer unkernelOS

unkernelOS est un site statique. Il n'y a aucun serveur à nous : le noyau, le disque, le bureau et l'IA tournent dans l'onglet ou chez le fournisseur choisi par la personne.

## Démarrer

Il faut [Bun](https://bun.com) 1.3 et, pour les scripts d'image et la vérification, Node 24.

```bash
bun install
bun run dev        # http://localhost:3080, rechargement à chaud
```

| Commande | Effet |
|---|---|
| `bun run dev` | développement, sert aussi les images Linux |
| `bun run build` puis `bun run start` | version de production sur le port 3080 (`PORT` pour changer) |
| `bun run typecheck` | types |
| `bun run test` | tests unitaires, une minute environ |
| `bun run docs:api` | réécrit la référence de l'API |
| `bun run fetch-distros` | télécharge Alpine et Debian de base |

`bun run dev` écoute aussi sur le réseau local. Hors de `localhost`, il faut HTTPS : sans lui le navigateur refuse les service workers et le disque rapide.

`bun run dev:vite` lance Vite seul : il n'a pas les images, donc pas de Linux.

### L'image Linux complète

Sans elle, la machine locale est la Debian de base d'unkernel : **ni Claude, ni Node, ni Bun, donc pas de Forge**. Le serveur prend `.cache/custom-distros/debian-full.erofs` dès que ce fichier existe.

Pour la construire, il faut un Linux arm64 avec `sudo` :

```bash
bun run fetch-distros
./scripts/build-debian-dev.sh "$(find .cache/distros -name debian.erofs | head -n1)" .cache/custom-distros/debian-full.erofs
node scripts/verify-debian-image.ts .cache/custom-distros/debian-full.erofs
```

Sur un Mac, le plus simple est de reprendre celle du site public, qui est découpée en morceaux de 1 Mo :

```bash
mkdir -p .cache/custom-distros && cd .cache/custom-distros
S=https://os.samlepirate.org/distros
D=$(curl -fsS $S/debian.json | jq -r .dir)
N=$(curl -fsS $S/debian.json | jq '(.size / .part) | ceil')
seq 0 $((N - 1)) | xargs -P 8 -I{} curl -fsS --retry 3 --create-dirs -o parts/{}.bin "$S/$D/{}.bin"
for i in $(seq 0 $((N - 1))); do cat parts/$i.bin; done > debian-full.erofs && rm -r parts
shasum -a 256 debian-full.erofs   # doit commencer comme le nom du dossier $D, après « debian- »
```

## Comment c'est fait

```
page (React)                       worker unkernel              ailleurs
┌──────────────────────────┐      ┌───────────────────┐
│ Desktop, apps, Forge      │      │ noyau Linux (wasm) │
│   │                       │      │ processeurs, JIT   │
│ VmService ── createKernel ┼─────▶│ disque : OPFS      │
│   │ exec, pty, fichiers   │ vsock│                    │
│ AgentOsBridge ◀──────────┼──────┤ osctl, osctl mcp   │
│   │                       │      │ réseau ────────────┼──▶ relais Wisp ──▶ Internet
└───┼───────────────────────┘      └─────────▲──────────┘
    │                                        │ pièces de 256 Kio
    └─ sw.js : en-têtes d'isolation, hors ligne, image Linux ◀── GitHub Pages
       vm-sw.js : /vm/<id>/<port>/ → serveur dans Linux
```

| Dossier | Contenu |
|---|---|
| `src/core/` | machine, réglages, API des agents, Forge, catalogue Linux |
| `src/core/vm-service.ts` | démarrage, arrêt, veille, commandes, clés dans Linux |
| `src/core/forge/` | projets, agent, publication, et la cage où ils tournent (`cage.ts`) |
| `src/wm/` | état du bureau et des fenêtres, `APP_CATALOG` |
| `src/components/horizon/` | bureau Horizon et interface de téléphone |
| `src/components/apps/` | une app par fichier |
| `src/gpu/` | terminal et fonds WebGPU, bureau 3D |
| `public/sw.js`, `vm-sw.js`, `vm-ws.js` | service workers et relais d'aperçu |
| `scripts/` | image Linux, vérifications dans un vrai navigateur |
| `server/` | serveurs local et de production, sans rôle sur GitHub Pages |
| `companion/`, `rune-apps/` | app macOS et démo, en Rust |

### Le démarrage

1. `main.tsx` installe `sw.js`. GitHub Pages n'envoie pas les en-têtes d'isolation dont Linux a besoin pour plusieurs processeurs : le service worker les ajoute, au prix d'un rechargement la toute première fois.
2. `Desktop` appelle `VmService.boot`, qui choisit le disque, prend le verrou d'onglet, regarde s'il y a une session en veille et appelle `createKernel`. En cas d'échec, il réessaie avec un seul processeur, puis hors du worker.
3. Linux lit son image à la demande. `sw.js` traduit chaque lecture en morceaux de 1 Mo, garde ce qu'il reçoit et redemande jusqu'à trois fois ce qui échoue.
4. Quand Linux répond, `attachAgentOsBridge` installe `osctl` et `window.unkernelOS`.
5. Douze secondes après le chargement, le reste du code et les morceaux nécessaires à Forge arrivent en arrière-plan.

### L'état

- **`wmStore`** : fenêtres, espaces, panneaux ouverts. `useWm()` rend tout l'état.
- **`VmService`** (Effect) : état de la machine. Préférez `useVm((s) => s.phase)` à l'état entier.
- **`modStore`**, **`reactiveEngine`** : apparence et données en direct.
- **`forgeStore`** : Linux est la seule source de vérité, tout est relu à chaque démarrage.
- **`surfaceRegistry`** : ce que chaque fenêtre publie aux agents.

Les placements d'Horizon sont des fonctions pures, dans `src/wm/horizon-layout.ts`.

### Le disque

ext4, dans OPFS, ou dans IndexedDB si OPFS manque. L'image est en lecture seule ; les modifications du système vont dans `/data/distros/<système>/upper`. `src/core/disk-choice.ts` choisit toujours l'emplacement où des fichiers existent déjà.

## Ajouter une app

1. `src/wm/wm-store.ts` : son identifiant dans `AppId`, ses tailles dans `APP_CATALOG`.
2. `src/components/Desktop.tsx` : l'import paresseux et son cas dans `renderWindowApp`.
3. `src/components/horizon/app-meta.tsx` : nom, phrase, icône, groupe, mots cherchés.
4. `src/components/Dock.tsx` et `ShellTaskbarAndMenu.tsx` : icône du bureau classique.

Utilisez les composants de `src/components/apps/shared/` (barres, onglets, menus) : ils gèrent déjà clavier et téléphone. `useAppSurface` publie l'app aux agents ; `state.dirty: true` active la question à la fermeture.

**Une app Linux** est un objet de plus dans `src/core/linux-apps/catalog.ts`. `packages` est retiré à la désinstallation, `libs` est gardé, un téléchargement direct a toujours sa taille et son SHA-256.

**Ce qui touche au contenu d'un projet** passe par `inCage()` (`src/core/forge/cage.ts`), Git compris : les réglages d'un dépôt peuvent lancer des programmes. Une commande qui a besoin du jeton GitHub reste dehors, derrière `kw_guard`.

**Un modèle Forge** est une entrée de `src/core/forge/templates.ts`. S'il n'a pas de paquets à télécharger, il doit marcher hors connexion : `record-start.ts` le joue pendant le déploiement pour savoir quels morceaux de l'image garder.

## Tester

```bash
bun run typecheck && bun run test
```

`test/` couvre la logique : disposition des fenêtres, réglages, Forge et sa publication (contre de vrais dépôts Git et un faux GitHub), service worker, catalogue, preuves, documentation. La cage, les permissions, les dossiers reliés, les copies de fichiers et la mise en ligne de l'app Git en ont aussi. **N'ont aucun test** : l'Éditeur, Fichiers, Notes, le Carnet, les automatisations et T3 Code.

Les parcours dans un vrai navigateur demandent `bun run dev` et un Chrome à part :

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --remote-debugging-port=9333 --user-data-dir=/tmp/unkernelos-test --enable-unsafe-webgpu http://localhost:3080/
```

| Commande | Ce qui est vérifié | Port de Chrome |
|---|---|---|
| `bun run test:horizon-browser` | fenêtres, tiroirs, téléphone, agents | 9333 |
| `bun run test:sonora-browser` | Musique et mini-apps ([fichiers à préparer](sonora.md#vérifier)) | 9333 |
| `bun run test:fullscreen-browser` | plein écran | lance le sien |
| `bun run test:modding-browser` | bureaux, thèmes, extensions | lance le sien |
| `bun run test:proof-glossary-browser` | Preuves | lance le sien |

En développement, `__os` dans la console pilote la machine : `await __os.sh("uname -a")`, `__os.suspend()`, `__os.config({ … })`, `__os.state()`.

**Aucune vérification ne tourne sur une pull request** : le déploiement fait les contrôles après la fusion. Lancez-les avant.

## Écrire dans l'interface

- En français, au vouvoiement, avec des mots que tout le monde comprend. Un bouton dit ce qu'il fait.
- Une erreur dit ce qui s'est passé et quoi faire.
- Une valeur passée à un script Linux va dans l'environnement ou entre guillemets échappés, jamais telle quelle. Une clé va **toujours** par l'environnement : le texte d'une commande est visible dans la liste des processus.
- Si vous changez un libellé, cherchez-le dans `docs/`.
