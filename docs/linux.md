# Linux

Un vrai noyau Linux tourne dans la page, grâce à [unkernel](https://github.com/pithings/unkernel). Vous êtes l'utilisateur `user`, avec `sudo` sans mot de passe.

## Ce qui est installé

Debian 13 (arm64) avec Git, GitHub CLI, Node.js, Bun, Python (NumPy, Matplotlib), Rust, C (gcc), OCaml, microML et Poule, SQLite, jq, ripgrep, tmux, Claude Code, Pi et T3 Code.

`apt`, `npm`, `bun` et `pip` fonctionnent. `g++`, `cmake`, Java ou Go ne sont pas là : `sudo apt install …`, ou le Catalogue pour Go.

« Réglages → Avancé » permet aussi Alpine, très léger. Debian et Alpine ont chacun leurs fichiers.

## Applications Linux

Le Catalogue en propose 32. Une app à fenêtre s'ouvre comme les autres, sur le bureau.

![Le Catalogue](images/catalogue.webp)

| Catégorie | Applications |
|---|---|
| Navigateurs | Firefox, Chromium |
| Code | Zed, Neovim, lazygit, Go, uv, Mousepad |
| IA | Claude Code, Codex, Antigravity, Grok Build, Pi ([les agents](agents.md)), OpenCode, un modèle local (Qwen3 0,6 B) |
| Terminal | htop, btop, tmux, Midnight Commander |
| Serveurs | SQLite, PostgreSQL, Valkey, nginx |
| Images et vidéo | mpv, GIMP, Inkscape |
| Bureautique | LibreOffice Writer, Evince |
| Jeux | Doom (Freedoom), Neverball, Démineur, SuperTuxKart (jamais essayé) |

- La plus lourde demande 850 Mo. Une grosse app prend plusieurs minutes à installer et une à deux minutes à son premier démarrage.
- Les grandes apps veulent 2 Go de mémoire : profil « Équilibré » ou au-dessus. Zed et le modèle local demandent WebGPU.
- L'installation continue fenêtre fermée, et reprend après une coupure.

> **PostgreSQL** : le désinstaller efface aussi vos bases, contrairement à ce que dit la question ([défaut E7](AUDIT.md#e7)). Exportez-les avant avec `pg_dump`.

## Performances

« Réglages → Performances → Profil ». Le changement prend effet au redémarrage de la machine.

| Profil | Mémoire | Processeurs (sur 8) | Effets |
|---|---|---|---|
| Économe | 384 Mo à 1 Go | 2 | réduits |
| Équilibré | 2 Go | 4 | complets |
| Performance | 3 Go | 6 | complets |
| Maximum | 3 Go | 7 | réduits, tout pour Linux |

**Automatique**, le choix de départ, prend « Économe » sur un téléphone ou une petite machine, « Performance » à partir de 8 cœurs et 8 Go, « Équilibré » sinon. Changer une valeur à la main donne « Personnalisé ».

Linux ne peut pas dépasser 3 Go. Une compression de la mémoire aide quand elle manque. Si le navigateur refuse la mémoire demandée, unkernelOS en prend moins sans le signaler.

## Vos fichiers

Ils sont sur un disque virtuel, dans le stockage privé du navigateur. Il fait 8 Go au départ, n'occupe que ce qu'il contient, et peut grandir (« Réglages → Stockage »).

**Ce qui l'efface** : vider les données du site, une fenêtre de navigation privée qui se ferme, ou le navigateur lui-même s'il manque de place. « Protéger » demande au navigateur de ne pas le faire.

**Un seul onglet à la fois.** Un second onglet affiche « Disque ouvert dans un autre onglet » et ne garde rien.

### Sauvegarder

| Pour garder | Où | Ce qui n'y est pas |
|---|---|---|
| un projet | Forge → « Publier » (même « Moi seulement ») | le reste |
| **toute la machine** | « Réglages → Stockage → Sauvegarder » : un fichier `.kwsparse` | réglages, comptes, musique, tiroirs |
| les réglages du bureau | « Pont des agents » → menu → « Enregistrer mon profil » | comptes, couleurs et widgets |
| l'apparence | « Réglages → Apparence → Mods et widgets → Exporter » | le reste |

**Le fichier `.kwsparse` contient vos clés** (IA et GitHub). Gardez-le comme un mot de passe.

Restaurer remplace tout le disque. Pour changer d'ordinateur ou de navigateur, sauvegardez dans l'un et restaurez dans l'autre.

### Changer d'adresse

unkernelOS est maintenant à **<https://os.samlepirate.org/>**. Le navigateur range les fichiers par adresse : ceux de `thesamlepirate.github.io/unkernelos` y restent, et cette adresse continue de marcher. Pour les emporter :

1. **À l'ancienne adresse** : « Réglages → Stockage → Sauvegarder ». Si vous avez changé des réglages ou ajouté des mini-apps, « Pont des agents » → menu → « Enregistrer mon profil » aussi.
2. **À la nouvelle** : « Réglages → Stockage → Restaurer », avec le fichier `.kwsparse`, puis votre profil au même endroit qu'à l'étape 1.
3. Reconnectez vos comptes, dans « Réglages → Comptes ».
4. **Vérifiez vos fichiers**, puis, à l'ancienne adresse : « Réglages → Avancé → Oublier les comptes et les clés ». Elle est partagée avec d'autres sites, qui pourraient les lire.
5. Supprimez le fichier `.kwsparse`, ou gardez-le en lieu sûr : il contient vos clés.

La musique, les tiroirs et l'apparence ont [leur propre sauvegarde](#sauvegarder).

### Un dossier de votre ordinateur

Avec Chrome ou Edge, « Fichiers → Ajouter → Relier un dossier de cet ordinateur » le fait apparaître dans `/mnt/host/`.

> **Ce sont vos vrais fichiers.** Ce que Linux ou un agent y efface est effacé sur votre ordinateur, sans corbeille. Mettre Linux en veille avec un dossier relié perd aussi les programmes ouverts ([défaut E1](AUDIT.md#e1)).

## Veille et reprise

« Réglages rapides → Mettre en veille » enregistre la mémoire de Linux. À la prochaine ouverture, vos terminaux et programmes reprennent où ils en étaient. Les connexions réseau et les fenêtres Linux graphiques, non.

La reprise n'est pas possible si unkernelOS ou son image Linux ont été mis à jour entre-temps : la machine démarre alors normalement, avec vos fichiers.

« Pause automatique », éteinte au départ, met Linux en veille quand la page est cachée depuis un moment et qu'aucun outil ne travaille.

## Sans connexion

Après une première visite, Linux et Forge redémarrent sans réseau, et vous pouvez créer, lancer et enregistrer des projets. L'IA, GitHub, les installations et le modèle « Application » ont besoin d'Internet.

« Réglages → Stockage → Tout télécharger » garde le système entier (environ 1 Go). Une mise à jour de l'image Linux **efface cette copie** : refaites-la avant un voyage.

## Réseau

Une page web ne peut pas ouvrir de connexion ordinaire. Linux passe donc par un **relais** (Wisp).

- Le site public utilise le relais du projet, et un relais public en secours. Les deux sont contactés ensemble, le premier qui répond est gardé.
- Le relais du projet n'ouvre que le web (ports 80 et 443) et `git://`. **Pas de SSH** sur le port 22 : utilisez `git` en HTTPS, ou `ssh.github.com` sur le port 443.
- npm, PyPI et Hugging Face sont joints directement par le navigateur, sans relais.
- Personne ne peut se connecter à votre machine de l'extérieur, sauf vos appareils Tailscale.

« Réglages → Réseau » permet de mettre votre propre relais ([comment en installer un](deployer.md#un-relais-réseau-à-vous)), de mesurer sa rapidité, ou de rejoindre un réseau **Tailscale**.

Ce que voit un relais : [Confidentialité](confidentialite.md#ce-que-voit-le-réseau).

## Son, caméra, appareils

« Réglages → Appareils ». Le navigateur demande toujours votre accord.

| Appareil | Dans Linux | Navigateurs |
|---|---|---|
| Son, micro | ALSA | tous |
| Caméra | `/dev/video0` | tous |
| Port série | `/dev/ttyACM0` | Chrome et Edge, ordinateur |
| USB | `lsusb` | Chrome et Edge |
| Bluetooth LE | `bluetoothctl` | Chrome et Edge |

Ces branchements viennent d'unkernel et n'ont pas été essayés ici avec de vrais appareils.

## Options dans l'adresse

Elles valent pour cette page seulement. `0` éteint, `1` allume.

| Option | Effet |
|---|---|
| `app=notes`, `prompt=…` | ouvrir une app ; écrire une idée dans Forge sans l'envoyer |
| `safe=1` | démarrage de secours, sans vos modifications du système |
| `distro=debian`, `alpine`, `none` | système |
| `mem=1024`, `cpus=2` | mémoire en Mo, processeurs |
| `wisp=wss://…` ou `wisp=0` | relais, ou pas de réseau |
| `data=0` | sans disque : rien n'est gardé |
| `datastore=opfs`, `idb` ; `datasize=16` | type et taille du disque (Go) |
| `net`, `routes`, `jit`, `worker`, `shared` | réseau, accès direct à npm et PyPI, moteur |
| `gl`, `gpu`, `vk`, `va`, `wayland`, `display` | graphismes |
| `sound`, `mic`, `cam` | son, micro, caméra |

N'ouvrez pas un lien unkernelOS reçu d'un inconnu s'il contient des options que vous ne comprenez pas.
