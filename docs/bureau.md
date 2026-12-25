# Le bureau

Le bureau d'origine s'appelle **Horizon** : la fenêtre où vous travaillez est au centre, les autres restent vivantes sur les côtés.

![Une note au centre, le terminal rangé à gauche](images/fenetres.webp)

## Se repérer

- **Barre du haut** : toutes les applications (« unkernelOS »), quatre espaces de travail, le projet ouvert, « Rechercher ou agir », une, deux ou trois fenêtres au centre, espaces enregistrés, notifications, réglages rapides.
- **Dock** : vos apps, puis « Toutes les fenêtres » et « Réglages ».
- **Accueil** : il apparaît quand aucune fenêtre n'est au centre.

**« Rechercher ou agir » (⌘K ou Ctrl+K) est le raccourci à retenir.** On y trouve une app, un fichier, un texte copié, une action, ou on y écrit une idée à créer.

## Les fenêtres

| Vous voulez | Faites |
|---|---|
| Mettre de côté | Glissez la barre de titre vers la gauche ou la droite ; la fenêtre rapetisse mais continue de vivre |
| Réduire en icône | Glissez jusqu'au bord |
| Ramener | Touchez son étiquette, son icône ou l'app dans le dock |
| Plein écran | Double-clic sur la barre de titre, ou bouton vert |
| Redimensionner | Tirez un bord ou un coin |
| Tout voir | F3, ou « Toutes les fenêtres » |
| Tout faire sans glisser | Bouton « … » de la fenêtre, ou clic droit sur sa barre de titre |

Une icône de Musique rangée sur le côté sert de bouton lecture/pause.

**Le tiroir** de chaque fenêtre garde des notes, des textes copiés et des fichiers (25 Mo chacun) liés à ce que vous y faites. C'est aussi là que vous décidez si les agents peuvent lire et piloter cette fenêtre : **c'est permis au départ**.

**Rien n'est rouvert tout seul** quand vous rechargez la page. Pour retrouver une disposition, enregistrez-la dans « Espaces enregistrés ». Elle garde quelles fenêtres étaient ouvertes et où, pas les programmes qui y tournaient.

> **Enregistrez avant de fermer.** Le bureau prévient si vous fermez une fenêtre modifiée par son bouton, mais **pas** si vous passez par le menu du dock, si vous êtes en bureau classique, ou si vous fermez l'onglet du navigateur ([défaut E11](AUDIT.md#e11)).

## Raccourcis

Ils ne marchent pas quand vous tapez dans le Terminal, qui garde toutes les touches pour Linux.

| Touches | Action |
|---|---|
| ⌘K ou Ctrl+K | Rechercher ou agir |
| F3, ⌘E ou Ctrl+E | Toutes les fenêtres |
| F4 | Toutes les applications |
| Ctrl+1 à 4 | Changer d'espace |
| Ctrl/⌘+Alt+← → ↑ | Fenêtre à gauche, à droite, au centre |
| Ctrl/⌘+Alt+Z, avec Maj | Annuler, rétablir un déplacement |
| Alt+Tab | Fenêtre suivante, si votre système ne garde pas la touche |
| ⌘⇧V ou Ctrl+Maj+V | Textes copiés récemment |
| ⌘⇧L ou Ctrl+Maj+L | Masquer l'écran |
| ⌘1 à ⌘9, ⌘0, ⌘, | Ouvrir Forge, Terminal, Fichiers, Navigateur, Écran Linux, Git, Outils à installer, Moniteur, Éditeur, T3 Code, Réglages (Mac) |
| Échap | Fermer un panneau, annuler un geste |

**Sur un clavier français**, Ctrl+1 à 4 ne répond pas ([défaut connu](AUDIT.md#bureau-et-accessibilité)) : utilisez les numéros de la barre du haut. Les raccourcis ne se modifient pas.

**Coins de l'écran** : amener la souris en haut à gauche montre toutes les fenêtres, en bas à gauche toutes les applications. Cela se change dans « Réglages → Apparence → Effets et sons ».

Les raccourcis propres à chaque app sont dans [Les applications](applications.md).

## Sur téléphone

<img src="images/telephone-accueil.webp" width="280" alt="L'accueil sur téléphone : un champ, des idées, huit apps et une barre en bas">

Chaque app prend tout l'écran, au-dessus de la barre « Accueil », « Créer », « Chercher », « Fenêtres ».

| Geste | Effet |
|---|---|
| Glisser la barre vers le haut | Toutes les fenêtres, en cartes |
| Glisser la barre de côté | App voisine |
| Lancer une carte vers le haut | La fermer |
| Retour du téléphone | Revenir d'un écran |

Le Terminal ajoute une rangée de touches (Esc, Tab, Ctrl, flèches…) et un mode pour sélectionner au doigt. Une tablette et un ordinateur tactile gardent le bureau.

## Réglages rapides

En haut à droite : mode clair ou sombre, sons, animations, fond d'écran, lumière chaude, mise en veille de Linux, bureau classique, installation de l'app.

**Mode privé** : les tiroirs n'enregistrent plus rien. **Il ne couvre pas les textes copiés**, et il s'éteint quand la page est rechargée ([défaut E18](AUDIT.md#e18)).

**Masquer l'écran** cache le bureau aux regards. Ce n'est pas un verrou : un clic suffit pour revenir.

## Changer d'apparence

« Réglages → Apparence » : couleurs, clair ou sombre, fond, taille du texte. L'app « Personnalisation » propose aussi 16 bureaux complets, de Windows 95 à macOS ou GNOME, et des bureaux en 3D. Ils utilisent le **bureau classique** ; « Revenir à Horizon » reste affiché en bas à droite. Tout est détaillé dans [Personnaliser](personnaliser.md).

## Accessibilité

Horizon se pilote au clavier, chaque bouton a un nom pour les lecteurs d'écran, et « Moins d'animations » suit aussi le réglage de votre système. Une vérification automatique (axe-core, WCAG 2.1 A et AA) sur six écrans n'a relevé qu'un défaut : le [zoom de la page est bloqué](AUDIT.md#bureau-et-accessibilité) sur Android. Cet outil ne voit pas tout, et aucun essai n'a été fait avec un vrai lecteur d'écran.

Le bureau **classique** et la 3D ne sont pas utilisables au clavier seul.
