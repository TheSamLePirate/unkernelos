<img src="assets/icon.svg" width="64" height="64" alt="">

# unkernelOS

**Un vrai Linux, une IA et vos apps, dans un onglet de navigateur.** Décrivez une application, regardez une IA la construire, puis publiez-la sur GitHub Pages. Rien à installer, aucun compte chez nous, et cela marche aussi sur un téléphone.

**[Ouvrir unkernelOS](https://os.samlepirate.org/)** · [Premiers pas](docs/demarrer.md) · [Toute la documentation](docs/README.md)

*In English: a real Linux kernel (WebAssembly) in a browser tab, with a desktop, coding agents and one-click publishing to GitHub Pages. The interface and the documentation are in French.*

![L'accueil : un champ pour décrire une application, un dock d'apps](docs/images/accueil.webp)

## Ce qu'on peut y faire

| | |
|---|---|
| **Créer une app en la décrivant** | [Forge](docs/forge.md) fait travailler Claude Code, Codex, Antigravity, Grok ou Pi avec votre compte, montre le résultat en direct et garde une version après chaque demande. |
| **La mettre en ligne** | Un bouton construit l'app, cherche les clés oubliées, envoie le code sur votre GitHub et ouvre le site, avec un code QR pour le téléphone. |
| **Se servir d'un vrai Linux** | Debian 13 avec Git, Node, Bun, Python, Rust, C, OCaml, SQLite, Claude Code… et 32 [applications Linux](docs/linux.md#applications-linux) à installer en un clic, de Firefox à LibreOffice. |
| **Travailler comme sur un bureau** | 33 [apps intégrées](docs/applications.md), fenêtres, espaces de travail, recherche, thèmes, et une interface à part pour le [téléphone](docs/bureau.md#sur-téléphone). |
| **Continuer sans connexion** | Linux et Forge redémarrent hors ligne ; seuls l'IA, GitHub et les installations demandent Internet. |
| **Laisser un agent piloter** | 113 actions accessibles par [`osctl`, MCP ou JavaScript](docs/api.md). |

## Ce qu'il faut

- **Un navigateur récent** : Chrome ou Edge 137, Firefox 153, Safari 27, ou plus récent.
- **Pour Forge** : un compte Claude, ChatGPT, Google, Grok ou GitHub Copilot, ou une clé Anthropic, OpenAI, Gemini, xAI ou OpenRouter ([les agents](docs/agents.md)).
- **Pour publier** : un compte GitHub gratuit.

Vos fichiers restent dans votre navigateur. Pensez à les [sauvegarder](docs/linux.md#sauvegarder), et lisez [ce qui est protégé et ce qui ne l'est pas](docs/confidentialite.md) avant d'y mettre des données sensibles.

## Développer

```bash
bun install
bun run dev          # http://localhost:3080
bun run typecheck
bun run test
```

Au premier lancement local, Linux démarre sur une Debian **nue**, sans Claude, Node ni Bun. Pour avoir la même machine que le site, suivez [Installer l'image complète](docs/developper.md#limage-linux-complète).

| Pour… | Lire |
|---|---|
| comprendre le code et y contribuer | [Développer unkernelOS](docs/developper.md) |
| héberger votre copie, avec votre relais réseau | [Déployer](docs/deployer.md) |
| piloter le bureau depuis un script ou un agent | [API](docs/api.md) et sa [référence](docs/api-reference.md) |
| créer une mini-app | [Mini-apps](docs/app-sdk.md) |
| changer l'apparence, brancher des données en direct | [Personnaliser](docs/personnaliser.md) |
| tout faire tourner depuis un Mac, sans relais public | [Companion macOS](companion/README.md) |
| connaître les défauts recensés | [Audit](docs/AUDIT.md) |

## Licence

[MIT](LICENSE). L'image Linux et le [Companion](companion/THIRD_PARTY.md) contiennent des logiciels tiers, chacun sous sa propre licence.

Construit avec [unkernel](https://github.com/pithings/unkernel) (Linux en WebAssembly), React 19, Effect, Tailwind CSS 4, Three.js et Bun.
