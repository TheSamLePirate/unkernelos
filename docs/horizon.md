# Horizon : fonctionnement interne

Pour s'en servir, lisez [Le bureau](bureau.md). Cette page s'adresse à qui modifie Horizon ou écrit une app qui s'y intègre.

Horizon compose les applications réelles dans un plan central et une profondeur continue vers les deux côtés. Chaque fenêtre reste montée avec sa session React, son terminal ou sa surface Linux : les vues latérales ne sont pas des captures.

## Placement

- Une fenêtre est `center`, `left` ou `right`, avec une profondeur, une hauteur et un point de saisie de 0 à 1 (`src/wm/horizon-layout.ts`).
- Sa taille suit `exp(-2,65 × profondeur)`, sa rotation `22° × profondeur`. « Fenêtres à plat » supprime la rotation, pas la réduction.
- Le geste commence après 5 px à la souris, 10 px au doigt. À partir d'une profondeur de 0,94, elle devient une icône latérale ; le repère annonce « Relâchez pour réduire en icône ».
- Échap, l'annulation du pointeur ou un changement de taille de la page annulent le geste. 30 placements peuvent être annulés.
- Une, deux ou trois fenêtres au centre ; les autres vont dans l'aile la moins remplie (`settleHorizon`).
- Le plein écran couvre tout le navigateur sans recréer l'app. Agents : `wm.snap` avec `zone: "maximize"`, puis `zone: "none"`.
- Le terminal garde toutes les touches, F3 et F4 compris. Ailleurs, l'app, la saisie et la composition passent avant les raccourcis du bureau.

**Ne sont pas gardés au rechargement** : les fenêtres ouvertes, la disposition 1/2/3, le mode à plat, le mode privé, les partages avec les agents.

Ouvrir un tiroir sur une surface distante ou dockée agrandit temporairement son plan pour permettre la lecture, tout en conservant sa profondeur mémorisée et sa session. Le fermer retrouve sa taille précédente. Le tiroir est ajusté au viewport avec son propriétaire ; il ne devient pas un panneau global du bureau. Sur téléphone, il coulisse à l’intérieur de la fenêtre.

Sur téléphone, chaque app occupe tout l’écran au-dessus d’une barre **Accueil, Créer, Chercher, Fenêtres** (sur le côté en paysage). **Fenêtres** montre les vraies sessions en cartes : glisser de côté pour parcourir, vers le haut pour fermer. Glisser sur la barre passe à l’app voisine ; le bouton retour du téléphone revient d’un écran. Un écran tactile seul ne suffit pas à choisir ce mode : un ordinateur portable tactile garde le bureau. Sur tablette, les contrôles et les zones de resize sont agrandis. La sélection tactile du terminal possède un mode explicite pour la distinguer du défilement.

## Bureaux, thèmes et mods

Horizon est le bureau par défaut des nouvelles installations. **Réglages → Apparence → Thème** et **Personnalisation → Bureaux** permettent de passer entre Horizon et le bureau classique. Les fenêtres, sessions, brouillons, terminaux et surfaces applicatives restent montés pendant la bascule. Les coordonnées classiques sont conservées ; revenir à Horizon retrouve les placements spatiaux mémorisés.

Choisir une variante Windows, GNOME, KDE, XFCE, Compiz, macOS ou visionOS active son vrai bureau classique et ses décors. Une décoration classique, un réglage de dock/taskbar ou un effet de fenêtres classique active également ce bureau. Activer une scène 3D sélectionne le compositor 3D classique. La variante **Horizon** rétablit le profil spatial par défaut. Une simple bascule de bureau conserve les réglages de thème en cours.

Les couleurs, polices, transparences et flous partagent les tokens du moteur de thèmes. Les fenêtres Horizon publient aussi les sélecteurs `.glass-surface` / `.glass-surface-focused`, le dock `.glass-dock`, la barre `.glass-bar` et les titres `[data-unkernel-titlebar]`. Les mods CSS existants et le CSS utilisateur peuvent ainsi cibler les deux bureaux. Les widgets HTML et les effets sont disponibles dans Horizon (« Horloge et notes » est propre au bureau classique) ; les emplacements réactifs `topbar`, `dock` et `titlebar` le sont aussi.

Choisir une image ou un shader remplace le paysage d’origine dans Horizon. **Réglages → Apparence → Thème**, fond « Paysage Horizon », le rétablit. Le choix du bureau et du fond est conservé dans les variantes personnalisées et les exports/imports de configuration.

Le contenu applicatif utilise un hôte DOM stable lors d’un changement de décor. La bascule utilise [les déplacements DOM atomiques](https://developer.mozilla.org/en-US/docs/Web/API/Element/moveBefore) lorsqu’ils sont disponibles pour conserver aussi les documents d’iframe. Sur un navigateur sans cette API, les composants React et leurs états restent montés, mais les iframes peuvent se recharger lors de la bascule.

## Tiroirs et reprise

Les métadonnées, extraits, événements et dispositions sont dans IndexedDB `unkernelos-horizon`. Les blobs sont stockés séparément afin qu’un changement de disposition ne réécrive pas tous les fichiers joints. Le statut distingue l’enregistrement en cours et les erreurs de conservation. Les éléments épinglés et fichiers restent conservés ; l’historique de texte non épinglé est limité à 100 éléments par contexte.

Deux fenêtres ont des tiroirs distincts. Notes, l’éditeur et l’explorateur associent leur contexte au document/dossier et à la vue. Une réouverture peut retrouver un contexte non utilisé de ce document, avec priorité au plus récent. La reprise d’un espace conserve les identifiants et les placements. Les documents Notes et IDE ainsi que le dossier de l’explorateur sont réouverts depuis leurs références.

Une disposition enregistrée ne constitue pas un snapshot de la mémoire Linux : un terminal fermé rouvre un processus ; une app Wayland disparue doit être relancée. Un document non enregistré est protégé par le dialogue de fermeture du **cadre Horizon** seulement : ni le menu du dock, ni le bureau classique, ni la fermeture de la page ne posent la question ([défaut E11](AUDIT.md#e11)).

Le mode privé empêche les nouveaux ajouts dans les tiroirs et leurs événements. Il ne supprime rien, ne couvre pas les textes copiés et s’éteint au rechargement ([défaut E18](AUDIT.md#e18)). Les exports du tiroir contiennent les références et extraits ; les blobs se téléchargent individuellement.

## Applications compatibles avec le dock

`useAppSurface` accepte une présentation déclarative `dock` en plus de l’état et des actions de la session. L’application reste la source de vérité ; sa révision doit évoluer avec les changements d’état, y compris ceux de sa présentation dans le dock. Exemple pour un lecteur déjà implémenté :

```tsx
useAppSurface({
  revision,
  state: { playing, title },
  dock: {
    label: playing ? "Mettre en pause" : "Lire",
    glyph: playing ? "pause" : "play",
    value: title,
    detail: artist,
    primaryAction: playing ? "pause" : "play",
    progress: duration ? currentTime / duration : 0,
  },
  actions: {
    play: { label: "Lire", run: () => player.play() },
    pause: { label: "Mettre en pause", run: () => player.pause() },
  },
});
```

Champs disponibles : `label`, `value`, `detail`, `glyph`, `primaryAction`, `progress` (0–1). Les glyphes fournis sont `play`, `pause`, `sun`, `cloud`, `rain`, `snow`, `activity` ; sans glyphe, l’icône de l’application est utilisée. Une météo pourrait publier `glyph: "sun", value: "21°"` depuis ses vraies données. Ce contrat ne crée pas un lecteur ou un service météo factice.

Musique utilise cette interface pour proposer play/pause et la progression dans les docks gauche/droite. Images et sons utilise aussi cette interface : son élément de dock devient une commande pause/reprise et expose son scénario courant. Notes montre son état enregistré/modifié. Pour les autres apps, l’icône rappelle la fenêtre ; les commandes de contexte et de rappel restent distinctes. Les actions du dock sont déclenchées par l’utilisateur ; les agents continuent à utiliser les grants et contrôles de révision décrits ci-dessous.

La vue de dock ne remplace pas le composant applicatif et ne suspend pas implicitement son processus. Une app non compatible reste ouverte avec une icône de rappel. Plusieurs colonnes se forment si un dock contient plus d’éléments que la hauteur disponible.

## Agents

Notes, Éditeur, Fichiers, Terminal, Musique, Navigateur, Images et sons et les mini-apps publient des capacités adaptées à ce qu’ils savent exposer. Toutes les autres fenêtres publient au moins `ui.activate`, `ui.input` et `ui.scroll`. Une prévisualisation iframe reste opaque : son URL et sa commande de rechargement sont disponibles, pas un accès fictif à son DOM.

Le contexte et toutes les actions publiées sont partagés par défaut avec les agents du système. Le tiroir permet de rendre une session privée. Les grants explicites restent disponibles pour limiter un accès aux éléments et aux actions sélectionnés ; ils expirent après 15 minutes et sont révocables. Le mode privé global coupe le partage par défaut. Préparer une demande dans le Studio d’agents n’exécute pas automatiquement une mission.

Méthodes (voir aussi [API et agents](api.md#piloter-une-fenêtre)) :

- `horizon.status` : mode, disposition et placements.
- `wm.desktop.set` avec `mode: "horizon"` ou `mode: "classic"` : changer de bureau en conservant les sessions. `mod.variant.apply` active également le bureau de la variante choisie ; `mod.status` expose le bureau et le fond actifs.
- `horizon.sessions` : cibles, capacités, schémas des paramètres, état du partage et révisions.
- `horizon.session.read` avec `windowId` : état et tiroir de la session partagée. `grantId` optionnel applique un périmètre explicite.
- `horizon.session.action` avec `windowId`, `action`, `expectedRevision`, `requestId`, `args` : action publiée et révision vérifiée ; un même requestId est dédupliqué. `grantId` est optionnel pour un périmètre explicite.

Les nouveaux grants complètent le pare-feu OS existant ; ils ne remplacent pas ses permissions globales pour les anciennes méthodes. La révocation interdit les nouvelles commandes, mais ne promet pas d’annuler une opération déjà engagée lorsque l’application n’a pas de mécanisme d’annulation.

## Vérification

Les commandes et la préparation du navigateur sont dans [Développer](developper.md#tester).

Les captures et les rapports sont dans `.cache/horizon-qa/`, `.cache/fullscreen-qa/` et `.cache/modding-qa/`. Les tests vérifient les vraies fenêtres, les gestes via le pointeur, la sélection, les tiroirs, la persistance, les fichiers Linux et les permissions. Les gestes tactiles sur matériel réel, les lecteurs d’écran et toutes les variantes de pilotes Wayland/GPU nécessitent une validation dédiée ; le profil émulé ne certifie pas ces appareils.

La projection des pointeurs du terminal, de GL et de l’adaptateur d’entrée Wayland utilise les coordonnées locales du plan transformé. Les menus de shell et de l’explorateur sont rendus dans le repère écran. Les popups natifs complexes des clients Wayland dépendent aussi du comportement du compositor wland et doivent être vérifiés client par client.

Le SDK des applications et ses exemples Bun/Node/Rust sont documentés dans [app-sdk.md](app-sdk.md). Le lecteur intégré est décrit dans [sonora.md](sonora.md).
