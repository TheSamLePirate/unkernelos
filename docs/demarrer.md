# Premiers pas

De la page vide à une application en ligne. Comptez dix minutes, surtout pour connecter vos comptes.

## 1. Ouvrir

Allez sur **<https://os.samlepirate.org/>**. Vous veniez de `thesamlepirate.github.io` ? Voyez [Changer d'adresse](linux.md#changer-dadresse). Linux démarre en quelques secondes, puis l'accueil s'affiche.

La première visite télécharge environ 50 Mo pour démarrer. Une fois lancé, unkernelOS va chercher en arrière-plan environ 130 Mo de plus, pour que Forge marche aussi sans connexion. Il ne le fait pas si votre navigateur est en économie de données ou signale un réseau mobile. **Un iPhone ne le signale jamais** : préférez le Wi-Fi pour la première ouverture.

Pour l'avoir comme une application : « Réglages rapides » (en haut à droite), puis « Installer sur cet appareil ».

## 2. Décrire votre app

Dans le champ de l'accueil, écrivez ce que vous voulez avec vos mots :

> Un minuteur pour réviser, avec des séances de 25 minutes, des pauses et le total de la journée.

Appuyez sur « Créer ». **Forge** s'ouvre.

![Forge : décrire une app ou partir d'un modèle](images/forge.webp)

## 3. Connecter une IA

Forge vous le demande la première fois.

- **Abonnement Claude** (Pro ou Max) : « Se connecter à Claude », autorisez sur la page qui s'ouvre, puis collez le code affiché.
- **Clé API** Anthropic, OpenAI, Google Gemini ou OpenRouter : collez la clé. Vous payez alors à l'usage, chez ce fournisseur.

Votre idée part dès que la connexion est faite.

## 4. Regarder, corriger

L'IA écrit l'app et l'aperçu se met à jour. Pour changer quelque chose, demandez-le : « Mets le bouton en vert », « Ajoute un son à la fin ».

- **Montrer** : touchez un élément de l'aperçu, puis dites ce qu'il faut en faire.
- **Réparer** : ce bouton apparaît quand l'app rencontre une erreur.
- **Versions** : revenez à n'importe quelle étape. Rien n'est effacé.

## 5. Publier

« Publier », puis « Se connecter à GitHub » : tapez sur GitHub le code affiché. Choisissez un nom, « Mettre en ligne ». Au bout d'une minute environ, vous avez une adresse et un code QR à scanner avec votre téléphone.

**L'app et son code sont publics**, sauf si vous choisissez « Moi seulement » : dans ce cas le code est sauvegardé, mais il n'y a pas de site.

## Et ensuite

- **Sauvegardez votre travail.** Tout est dans ce navigateur : vider ses données efface vos projets. Publier sur GitHub en fait une copie ; « Réglages → Stockage → Sauvegarde » copie toute la machine. Voir [Sauvegarder](linux.md#sauvegarder).
- **Un seul onglet à la fois** : un deuxième onglet n'a pas accès au disque, et ce que vous y faites est perdu.
- Pour aller plus loin : [Forge en détail](forge.md), [le bureau](bureau.md), [les applications](applications.md).

## Essayer sans compte

Sans IA ni GitHub, vous pouvez déjà partir d'un modèle dans Forge et le modifier à la main, taper des commandes dans le Terminal, écrire des notes, ou installer Firefox ou un jeu depuis le Catalogue.
