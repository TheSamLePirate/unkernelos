# Documentation d'unkernelOS

## Utiliser

1. [Premiers pas](demarrer.md) : de l'ouverture de la page à une app en ligne.
2. [Forge](forge.md) : créer, corriger et publier une application avec une IA.
3. [Les agents de code](agents.md) : Claude Code, Codex, Antigravity, Grok Build et Pi ; comptes, modèles, mises à jour.
4. [Le bureau](bureau.md) : fenêtres, espaces, raccourcis, téléphone.
5. [Les applications](applications.md) : les 33 apps intégrées, une par une.
6. [Linux](linux.md) : performances, disque, sauvegarde, hors connexion, réseau, appareils, applications Linux.
7. [Confidentialité et sécurité](confidentialite.md) : où sont vos données et vos clés, qui peut les lire.
8. [Dépannage](depannage.md) : quand quelque chose ne marche pas.

## Construire et modifier

- [Développer unkernelOS](developper.md) : installation, architecture, tests, ajouter une app.
- [Déployer](deployer.md) : votre copie, l'image Linux, le relais réseau.
- [API et agents](api.md), avec la [référence des 113 méthodes](api-reference.md).
- [Mini-apps](app-sdk.md) : une app en un fichier HTML.
- [Personnaliser](personnaliser.md) : thèmes, extensions, widgets, données en direct.
- [Horizon](horizon.md) : fonctionnement interne du bureau.
- [Musique](sonora.md) : le lecteur et ses actions pour les agents.
- [Companion macOS](../companion/README.md) (en anglais).
- [L'être nécessaire](necessary-being.md) : l'exemple de preuve formelle livré avec l'app Preuves.

## État du projet

- [Audit du 25 décembre 2026](AUDIT.md) : défauts, risques et lenteurs, classés, avec leur correction.
- [Validation de Musique](sonora-validation.md) et [plans d'Horizon](../plans/horizon-desktop/) : relevés de novembre 2026, gardés pour mémoire.

## Tenir la documentation à jour

- La référence de l'API est **produite depuis le code** : `bun run docs:api`. Un test échoue si elle ne correspond plus.
- Le même test vérifie que chaque lien et chaque ancre de la documentation mène quelque part.
- Les libellés entre guillemets sont ceux de l'écran. Si vous en changez un dans le code, cherchez-le ici.
