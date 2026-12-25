# Confidentialité et sécurité

**En bref** : tout reste dans votre navigateur, il n'y a ni compte ni mesure d'audience chez nous. En échange, vos clés sont protégées comme le reste de votre profil de navigateur, pas davantage. Ne vous servez pas d'unkernelOS sur l'ordinateur de quelqu'un d'autre.

## Où sont vos données

| Donnée | Où | L'effacer |
|---|---|---|
| Fichiers et programmes de Linux | stockage privé du navigateur | « Réglages → Stockage → Tout effacer » ([avec « Garder le disque » allumé](AUDIT.md#e3)) |
| Clés d'IA, jeton GitHub | stockage local du navigateur, **en clair**, et `~/.unkernelos_env` dans Linux | « Réglages → Avancé → Oublier les comptes et les clés » |
| Machine en veille : toute sa mémoire | base locale du navigateur | redémarrer la machine |
| Textes copiés (50) | stockage local, en clair, mode privé compris | « Copiés récemment → Tout effacer » |
| Tiroirs, espaces enregistrés, musique | bases locales du navigateur | dans chaque app |
| Réglages, apparence, automatisations | stockage local | « Rétablir les réglages d'origine » |

**Pour tout effacer d'un coup** : supprimez les données du site dans les réglages de votre navigateur. C'est aussi le seul moyen d'effacer l'identité **Tailscale**, que « Oublier les comptes » laisse en place.

## Vos clés

- L'enregistrement d'une clé ne l'envoie qu'à son fournisseur, pour la vérifier.
- **Tout programme de la machine Linux peut les lire** : un paquet npm, un projet importé, un agent.
- Forge retire le jeton GitHub de l'environnement de l'agent. C'est une barrière contre l'erreur : le fichier reste lisible.
- Déconnecter GitHub ici ne retire pas l'autorisation : faites-le aussi sur [github.com](https://github.com/settings/applications).
- Pour limiter les dégâts, utilisez une clé d'API avec un plafond de dépense, créée pour unkernelOS.

**`os.samlepirate.org` ne sert qu'à unkernelOS**, pour qu'aucun autre site ne puisse lire vos clés. L'ancienne adresse, `thesamlepirate.github.io/unkernelos`, est partagée avec tous les sites du même compte, qui pourraient les lire : [déménagez](linux.md#changer-dadresse), puis oubliez-y vos comptes. La même chose vaut pour votre propre copie : donnez-lui [un domaine à part](deployer.md#un-domaine-à-part).

## Ce qui vous protège, et ce qui ne vous protège pas

| Situation | Protégé ? |
|---|---|
| Linux qui voudrait sortir de l'onglet et toucher à votre ordinateur | Oui, par le navigateur, sauf un dossier que vous avez relié |
| Un autre site web qui voudrait lire vos données | Oui, sauf s'il est à la même adresse (ci-dessus) |
| Une app que vous prévisualisez et qui ferait une erreur | Oui, ses données locales sont séparées |
| Une app **malveillante** que vous lancez dans l'aperçu | **Non** : elle est à la même adresse que le bureau |
| Un dépôt GitHub inconnu ouvert dans Forge | Jusqu'à « Je lui fais confiance ». Ensuite, **non** |
| Une mini-app venue d'ailleurs | Jusqu'à votre accord. Ensuite, **non** |
| Un fichier d'apparence venu d'ailleurs | Ses programmes arrivent éteints. Allumés, **non** |
| Une extension CSS venue d'ailleurs | Elle ne lit pas vos clés, mais peut contacter un site |
| Quelqu'un qui utilise le même profil de navigateur | **Non** |

**La règle** : n'ouvrez, n'importez et ne lancez que ce qui vient de quelqu'un de confiance.

« Pont des agents → Accès des agents » limite ce que les agents et les mini-apps peuvent faire du **bureau**. Cela ne limite pas ce qu'un agent fait déjà dans Linux avec son terminal. Ne comptez pas dessus contre un programme hostile.

## Ce que voit le réseau

**Le relais** par lequel passe Linux voit votre adresse IP et le nom des sites contactés. Il ne voit pas le contenu des échanges en HTTPS. Le site public en utilise deux : celui du projet, qui n'enregistre pas les destinations, et `wisp.mercurywork.shop`, tenu par des tiers, contacté au même moment et utilisé s'il répond le premier. Pour n'en utiliser qu'un, mettez son adresse dans « Réglages → Réseau ».

| Service | Quand | Ce qu'il reçoit |
|---|---|---|
| notre serveur (`os.samlepirate.org`, chez OVH en France) | toujours | votre adresse IP ; les visites ne sont pas enregistrées |
| GitHub Pages | toujours : l'image de Linux en vient | votre adresse IP |
| les deux relais | Linux relié à Internet | voir ci-dessus |
| Anthropic, OpenAI, Google, OpenRouter | quand vous utilisez leur IA | vos demandes et les fichiers que l'agent lit |
| api.github.com | connexion et publication | votre jeton et le code publié |
| npm, PyPI, Hugging Face | installations | les paquets demandés |
| Wikimedia, Poly Haven, jsDelivr | fonds d'écran en photo, bureau 3D ; **ouvrir « Réglages → Apparence → Thème » suffit** | votre adresse IP |
| Open-Meteo, CoinGecko, Binance, DuckDuckGo, Thum.io | widgets et données en direct, éteints au départ | la ville, la monnaie ou les sites affichés |
| le service vocal de votre navigateur | commande vocale | votre voix |
| Tailscale | si vous l'activez | l'identité de la machine |

## Signaler un problème

Pour une faille, **n'en publiez pas les détails** : ouvrez un [ticket](https://github.com/TheSamLePirate/unkernelos/issues) qui demande seulement un contact privé. Les autres défauts connus sont dans [l'audit](AUDIT.md).
