# Référence de l'API

<!-- Fichier produit par `bun run docs:api`. Ne pas le modifier à la main. -->

Les 113 méthodes, lues dans `src/core/agent-os-api.ts`. Le mode d'emploi (osctl, MCP, limites, permissions) est dans [api.md](api.md).

Un paramètre suivi de `*` est obligatoire. La colonne « Accès » dit ce que fait le réglage « Accès des agents » :

- **lecture** : permise même en « Lecture seule » ;
- **sans danger** : refusée en « Lecture seule », exécutée sans question dans les autres modes ;
- **accord** : demande votre accord en mode « Demander pour l'essentiel ».

Trois méthodes demandent un accord selon leurs paramètres : `system.screenshot` avec `savePath`, `wm.open` avec `props`, `workspace.openDir` avec `command`.

## Système

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `skills.list` | Lister les savoir-faire disponibles | `query` : string<br>`scope` : `all` `builtin` `guest`<br>`roots` : array | lecture |
| `skills.read` | Lire un savoir-faire | `id`\* : string | lecture |
| `guest.exec` | Lancer une commande Linux | `file` : string<br>`args` : array<br>`script` : string<br>`cwd` : string<br>`input` : string<br>`timeoutMs` : integer | accord |
| `guest.fs.list` | Lister un dossier | `path`\* : string | lecture |
| `guest.fs.read` | Lire un fichier | `path`\* : string<br>`offset` : integer<br>`length` : integer<br>`encoding` : `utf8` `base64` | lecture |
| `guest.fs.write` | Écrire un fichier | `path`\* : string<br>`content`\* : string<br>`encoding` : `utf8` `base64` | accord |
| `guest.fs.mkdir` | Créer un dossier | `path`\* : string<br>`to` : string | accord |
| `guest.fs.remove` | Supprimer un fichier | `path`\* : string<br>`to` : string | accord |
| `guest.fs.rename` | Renommer un fichier | `path`\* : string<br>`to`\* : string | accord |
| `guest.fs.copy` | Copier un fichier | `path`\* : string<br>`to`\* : string | accord |
| `system.info` | Lire l’état du système | aucun | lecture |
| `system.notify` | Envoyer une notification | `title`\* : string<br>`message`\* : string<br>`level` : `info` `success` `warn` `error`<br>`actionLabel` : string<br>`actionUrl` : string | sans danger |
| `system.openUrl` | Ouvrir une adresse web | `url`\* : string | accord |
| `system.clipboard.read` | Lire le presse-papiers | aucun | lecture |
| `system.clipboard.write` | Écrire dans le presse-papiers | `text`\* : string | sans danger |
| `system.clipboard.history` | Lire l’historique du presse-papiers | aucun | lecture |
| `system.speak` | Dire un texte à voix haute | `text`\* : string<br>`lang` : string<br>`rate` : number | sans danger |
| `system.sound` | Jouer un son | `cue` : `click` `open` `close` `snap` `notify` `workspace` `lock` `unlock` | sans danger |
| `system.screenshot` | Capturer l’écran | `savePath` : string | lecture |
| `system.syncDisk` | Enregistrer le disque | aucun | sans danger |
| `system.lock` | Verrouiller l’écran | `locked` : boolean | accord |
| `system.audio` | Couper ou remettre le son | `muted` : boolean | sans danger |
| `system.vm` | Mettre en pause ou redémarrer Linux | `action`\* : `suspend` `resume` `reboot` | accord |
| `swarm.status` | Voir l’équipe d’agents | aucun | lecture |
| `swarm.spawn` | Ajouter un agent à l’équipe | `name`\* : string<br>`role` : string<br>`harness` : `claude` `pi` `shell`<br>`cwd` : string<br>`initialCommand` : string | accord |
| `swarm.post` | Écrire à l’équipe | `from` : string<br>`to` : string<br>`text`\* : string | sans danger |
| `swarm.task` | Créer ou avancer une tâche | `action` : `add` `move`<br>`id` : string<br>`title` : string<br>`assignee` : string<br>`status` : `todo` `doing` `done` | sans danger |

## Fenêtres

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `horizon.status` | Lire l’état du bureau | aucun | lecture |
| `wm.desktop.set` | Changer de type de bureau | `mode`\* : `horizon` `classic` | sans danger |
| `horizon.sessions` | Lister les apps partagées | aucun | lecture |
| `horizon.session.read` | Lire l’état d’une app ouverte | `windowId`\* : string<br>`grantId` : string | lecture |
| `horizon.session.action` | Agir dans une app ouverte | `windowId`\* : string<br>`grantId` : string<br>`action`\* : string<br>`expectedRevision`\* : string<br>`requestId`\* : string<br>`args` : object | accord |
| `wm.apps` | Lister les apps | aucun | lecture |
| `wm.windows` | Lister les fenêtres ouvertes | aucun | lecture |
| `wm.open` | Ouvrir une app | `appId`\* : string<br>`props` : object<br>`forceNew` : boolean | sans danger |
| `wm.close` | Fermer une fenêtre | `windowId` : string<br>`appId` : string | accord |
| `wm.focus` | Passer à une fenêtre | `windowId`\* : string | sans danger |
| `wm.snap` | Ranger une fenêtre sur un bord | `windowId`\* : string<br>`zone`\* : `left` `right` `top-left` `top-right` `bottom-left` `bottom-right` `maximize` `none` | sans danger |
| `wm.pin` | Garder une fenêtre au premier plan | `windowId`\* : string<br>`pinned` : boolean | sans danger |
| `wm.moveResize` | Déplacer ou redimensionner une fenêtre | `windowId`\* : string<br>`x` : number<br>`y` : number<br>`width` : number<br>`height` : number | sans danger |
| `wm.tile` | Ranger les fenêtres | `layout`\* : `split-2` `grid-4` `focus-ide-preview` `focus-studio-terminal` `minimize-all` | sans danger |
| `wm.workspace.switch` | Changer de bureau | `workspace`\* : `1` `2` `3` `4` | sans danger |
| `wm.workspace.moveWindow` | Envoyer une fenêtre sur un autre bureau | `windowId`\* : string<br>`workspace`\* : `1` `2` `3` `4` | sans danger |
| `wm.overlay` | Ouvrir un panneau du système | `name`\* : `launcher` `missionControl` `controlCenter` `notifications` `commandPalette` `githubModal`<br>`open` : boolean | sans danger |
| `app.sdk` | Lire le guide des mini-apps | aucun | lecture |
| `app.list` | Lister les mini-apps | aucun | lecture |
| `app.install` | Ajouter une mini-app | `id`\* : string<br>`title`\* : string<br>`shortTitle` : string<br>`description` : string<br>`emoji` : string<br>`accent` : string<br>`html` : string<br>`guestPath` : string<br>`open` : boolean | accord |
| `app.open` | Ouvrir une mini-app | `id`\* : string | sans danger |
| `app.uninstall` | Supprimer une mini-app | `id`\* : string | accord |
| `wm.grid` | Ranger les fenêtres en grille | `mode` : `grid` `split-2` `master-stack` `columns-3` `cascade` | sans danger |

## Projets et fichiers

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `workspace.get` | Connaître le projet ouvert | aucun | lecture |
| `workspace.set` | Changer de projet | `dir`\* : string | sans danger |
| `workspace.openFile` | Ouvrir un fichier dans l’éditeur | `path`\* : string | sans danger |
| `workspace.openDir` | Ouvrir un dossier dans une app | `dir`\* : string<br>`app`\* : `explorer` `ide` `studio` `git` `terminal`<br>`command` : string<br>`title` : string | sans danger |
| `mount.list` | Lister les dossiers partagés de l’ordinateur | aucun | lecture |
| `media.open` | Ouvrir une image, un PDF, un son ou une vidéo | `path`\* : string | sans danger |

## Aperçu web

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `preview.open` | Ouvrir l’aperçu d’un serveur | `port`\* : number<br>`path` : string | sans danger |
| `preview.ports` | Lister les serveurs actifs | aucun | lecture |
| `preview.url` | Obtenir l’adresse d’un aperçu | `port`\* : number<br>`path` : string | lecture |

## Apparence

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `theme.list` | Lister les thèmes | aucun | lecture |
| `theme.set` | Changer de thème | `osTheme` : string<br>`wallpaperShader` : string<br>`kittyTheme` : string<br>`glassBlur` : number<br>`glassOpacity` : number<br>`desktopWidgets` : boolean<br>`uiSounds` : boolean<br>`dockMagnification` : boolean<br>`webgpuWallpaper` : boolean | sans danger |
| `mod.status` | Lire l’apparence actuelle | aucun | lecture |
| `mod.variants` | Lister les apparences complètes | aucun | lecture |
| `mod.variant.apply` | Appliquer une apparence complète | `id`\* : string | sans danger |
| `mod.variant.create` | Enregistrer l’apparence actuelle | `id`\* : string<br>`name`\* : string<br>`tagline` : string<br>`emoji` : string | sans danger |
| `mod.list` | Lister les extensions | `kind` : `theme` `decorator` `shader` `widget` `css` `shell` | lecture |
| `mod.toggle` | Activer ou couper une extension | `id`\* : string<br>`enabled` : boolean | sans danger |
| `mod.install` | Ajouter une extension | `id`\* : string<br>`name`\* : string<br>`kind`\* : `theme` `decorator` `shader` `widget` `css` `shell`<br>`scope` : `general` `specific`<br>`description` : string<br>`enabled` : boolean<br>`css` : string | accord |
| `mod.uninstall` | Supprimer une extension | `id`\* : string | accord |
| `mod.theme.set` | Modifier les couleurs | `enabled` : boolean<br>`name` : string<br>`accentPrimary` : string<br>`accentSecondary` : string<br>`glassRgb` : string<br>`elevatedRgb` : string<br>`blurPx` : number<br>`glassOpacity` : number<br>`borderColor` : string<br>`activeBorderColor` : string<br>`windowGlow` : string | sans danger |
| `mod.decorator.set` | Modifier le cadre des fenêtres | `style` : `macos` `macos-classic` `windows-95` `windows-xp` `windows-11` `gnome-adwaita` `kde-breeze` `xfce-lxde` `compiz-emerald` `visionos-glass` `cyber-hud` `minimal-swiss` `floating-zen` `tiling-i3`<br>`buttonPosition` : `left` `right`<br>`radiusPx` : number<br>`borderWidthPx` : number<br>`titlebarHeightPx` : number<br>`titleAlign` : `left` `center`<br>`titlebarAccentBar` : boolean<br>`showWorkspacePills` : boolean<br>`showSnapButtons` : boolean<br>`activeGlowPx` : number<br>`unfocusedOpacity` : number | sans danger |
| `mod.shell.set` | Modifier les barres du bureau | `taskbarMode` : `dock` `win95` `winxp` `win11` `kde-plasma` `xfce-lxde` `ios-springboard` `visionos-ornament`<br>`dockStyle` : `floating-glass` `full-taskbar` `minimal-pill` `cyber-rail` `hidden`<br>`dockRadiusPx` : number<br>`topBarStyle` : `glass` `floating-pills` `gnome` `ios` `retro` `minimal` `hidden`<br>`brandLabel` : string<br>`showStockWidgets` : boolean<br>`desktopIcons` : boolean<br>`compizWobbly` : boolean<br>`compizCube` : boolean<br>`visionOrnaments` : boolean<br>`springboardHome` : boolean | sans danger |
| `mod.fx.set` | Modifier les animations | `openAnimation` : `spring` `genie` `zoom` `flip3d` `fade`<br>`wobblyDrag` : boolean<br>`genieMinimize` : boolean<br>`burnClose` : boolean<br>`hoverTilt3d` : boolean<br>`dragGhostOpacity` : boolean<br>`dimInactive` : boolean<br>`chromaBorder` : boolean | sans danger |
| `mod.configure` | Régler une extension | `id`\* : string<br>`params`\* : object<br>`enabled` : boolean | accord |
| `mod.eyecandy.set` | Modifier les détails animés | `cursorSpotlight` : boolean<br>`cursorTrail` : `none` `aurora` `stardust` `neon-ribbon`<br>`clickRipples` : boolean<br>`ambientParticles` : `none` `sakura` `snow` `fireflies` `rain` `matrix-sparks` `embers`<br>`ambientParticleDensity` : number<br>`nightShiftWarmth` : number<br>`colorProfile` : `neutral` `oled-vivid` `cinema-warm` `nordic-cool` `cyber-hdr` `monochrome-ink`<br>`glassGrain` : number<br>`vignetteStrength` : number<br>`edgeBreathGlow` : boolean<br>`specularSheen` : boolean<br>`geometryHud` : boolean<br>`soundProfile` : `crystal` `mechanical` `synth-retro` `zen-wood` `silent`<br>`showPerfHud` : boolean<br>`hotCorners` : object | sans danger |
| `mod.backdrop.set` | Choisir une image de fond | `id` : string ou null<br>`url` : string | accord |
| `mod.desktop3d.set` | Régler le bureau 3D | `enabled` : boolean<br>`layout` : `curved-cockpit` `spatial-grid` `compiz-cube` `studio-desk` `gallery-ring`<br>`scene` : `ocean-sunset` `alpine-fjord` `earth-orbit` `jupiter-orbit` `lunar-horizon` `aurora-fjord`<br>`hdriPreset` : `auto` `venice-4k` `alpine-4k` `night-4k` `clouds-4k` `twilight-4k` `clear-sky-4k` `space-void` `custom`<br>`hdriUrl` : string<br>`hdriBackground` : boolean<br>`shadowsEnabled` : boolean<br>`doubleSidedWindows` : boolean<br>`spatialChrome3d` : boolean<br>`showControlsHud` : boolean<br>`moveSpeed` : number<br>`camera` : `focus` `overview` `reset`<br>`cameraSpeed` : number<br>`bloomIntensity` : number<br>`particleDensity` : number | sans danger |
| `mod.shader.set` | Choisir un fond animé | `id` : string ou null<br>`name` : string<br>`wgsl` : string<br>`description` : string | accord |
| `mod.widget.upsert` | Ajouter ou modifier un widget | `id`\* : string<br>`title` : string<br>`emoji` : string<br>`description` : string<br>`x` : number<br>`y` : number<br>`width` : number<br>`height` : number<br>`enabled` : boolean<br>`transparent` : boolean<br>`html` : string | accord |
| `mod.widget.remove` | Supprimer un widget | `id`\* : string | accord |
| `mod.css.set` | Ajouter du CSS | `id` : string<br>`name` : string<br>`css`\* : string<br>`enabled` : boolean | accord |
| `mod.signal.list` | Lire les mesures en direct | aucun | lecture |
| `mod.signal.set` | Envoyer une mesure | `key` : string<br>`value` : tout<br>`signals` : object<br>`unit` : string<br>`label` : string | sans danger |
| `mod.source.upsert` | Ajouter une source de données | `id`\* : string<br>`name` : string<br>`emoji` : string<br>`kind`\* : `shell` `python` `bun` `node` `http` `js`<br>`enabled` : boolean<br>`intervalMs` : number<br>`outputPrefix` : string<br>`code`\* : string<br>`parser` : string | accord |
| `mod.source.run` | Interroger une source de données | `id`\* : string | accord |
| `mod.source.remove` | Supprimer une source de données | `id`\* : string | accord |
| `mod.binding.upsert` | Relier une mesure à l’apparence | `id`\* : string<br>`name` : string<br>`enabled` : boolean<br>`target`\* : string<br>`cssVarName` : string<br>`expression`\* : string | accord |
| `mod.binding.remove` | Supprimer un lien | `id`\* : string | accord |
| `mod.script.upsert` | Ajouter un script | `id`\* : string<br>`name` : string<br>`enabled` : boolean<br>`intervalMs` : number<br>`code`\* : string | accord |
| `mod.script.remove` | Supprimer un script | `id`\* : string | accord |
| `mod.surface.upsert` | Afficher un élément sur le bureau | `id`\* : string<br>`name` : string<br>`enabled` : boolean<br>`contentType`\* : `html` `iframe` `canvas`<br>`slot`\* : `wallpaper` `desktop` `overlay` `topbar` `dock` `titlebar` `3d-panel`<br>`x` : number<br>`y` : number<br>`width` : number<br>`height` : number<br>`html` : string<br>`iframeUrl` : string<br>`script` : string<br>`canvasScript` : string<br>`pose3d` : object | accord |
| `mod.surface.remove` | Retirer un élément du bureau | `id`\* : string | accord |
| `mod.reset` | Revenir à l’apparence d’origine | aucun | accord |

## Votre navigateur

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `browser.open` | Ouvrir une page dans le navigateur | `url`\* : string<br>`newWindow` : boolean | accord |
| `browser.download` | Télécharger un fichier sur votre ordinateur | `path`\* : string<br>`filename` : string | accord |
| `browser.prompt` | Vous poser une question | `question`\* : string<br>`defaultValue` : string | sans danger |
| `browser.confirm` | Vous demander votre accord | `question`\* : string | sans danger |
| `browser.storage.get` | Relire une donnée gardée | `key`\* : string | lecture |
| `browser.storage.set` | Garder une donnée | `key`\* : string<br>`value`\* : tout | sans danger |

## GitHub

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `github.status` | Vérifier la connexion à GitHub | aucun | lecture |
| `github.deployPages` | Mettre un site en ligne | `dir` : string<br>`repoName` : string<br>`commitMessage` : string<br>`isPrivate` : boolean | accord |

## Apps Linux

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `wayland.list` | Lister les fenêtres Linux | aucun | lecture |
| `wayland.control` | Agir sur une fenêtre Linux | `key`\* : string<br>`action`\* : `focus` `resize` `close`<br>`width` : number<br>`height` : number | accord |

## Serveurs et automatisations

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `services.list` | Lister les serveurs enregistrés | aucun | lecture |
| `services.add` | Enregistrer un serveur | `name`\* : string<br>`command`\* : string<br>`cwd` : string<br>`port` : number<br>`start` : boolean | accord |
| `workflow.list` | Lister les automatisations | aucun | lecture |
| `workflow.run` | Lancer une automatisation | `id`\* : string | accord |
| `t3.status` | Lire l’état de T3 Code | aucun | lecture |
| `t3.start` | Démarrer T3 Code | `cwd` : string<br>`openWindow` : boolean | accord |
| `t3.stop` | Arrêter T3 Code | aucun | accord |
| `t3.project.add` | Ajouter un projet à T3 Code | `dir`\* : string | accord |

## Réglages

| Méthode | Ce qu'elle fait | Paramètres | Accès |
|---|---|---|---|
| `config.get` | Lire les réglages | aucun | lecture |
| `config.set` | Modifier les réglages | `patch`\* : object | accord |
