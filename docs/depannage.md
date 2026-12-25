# Dépannage

## Linux ne démarre pas

1. « Réessayer ».
2. Rechargez la page.
3. **Mettez votre navigateur à jour.** Un navigateur trop ancien affiche le même message qu'une panne. Il faut Chrome ou Edge 137, Firefox 153, Safari 27, ou plus récent.
4. « Ça ne marche toujours pas ? » → « Démarrer en mode simplifié ».
5. Ajoutez `?safe=1` à l'adresse : Linux démarre sans vos modifications du système. Vos fichiers y restent, dans `/data/distros/debian/upper`.

| Message | Explication |
|---|---|
| Pas de connexion | La première ouverture demande Internet. unkernelOS réessaie seul au retour du réseau. |
| Une partie de Linux manque sur cet appareil | Cette partie n'a jamais été téléchargée. Reconnectez-vous ; « Tout télécharger » évite la surprise. |
| unkernelOS a été mis à jour | « Recharger ». |
| Disque ouvert dans un autre onglet | Fermez l'autre onglet, puis rechargez. |
| Le disque de la machine ne répond pas | Rechargez. Vos fichiers n'ont pas été touchés. |

**Mes fichiers ont disparu.** N'effacez rien. Fermez tous les onglets d'unkernelOS, puis rouvrez-en un seul : il arrive que la machine démarre sur un disque vide [sans le dire](AUDIT.md#e2). Vérifiez aussi que vous êtes dans le même navigateur, le même profil, et à la même adresse.

**L'écran reste sur « Votre bureau est prêt ».** Linux s'est éteint, par exemple avec `sudo poweroff`. Rechargez la page.

## C'est lent

- « Réglages → Performances » : essayez « Performance » si l'ordinateur est puissant, « Économe » s'il peine, puis « Redémarrer ».
- Regardez dans « Processus » ce qui occupe la machine. Forge laisse tourner l'aperçu de chaque projet ouvert ; redémarrer Linux les arrête.
- Fermez les bureaux en 3D et les effets animés.
- Les téléchargements dépendent du relais : « Réglages → Réseau → Mesurer ».

## Pas d'Internet dans Linux

1. « Réglages → Réseau » : « Relier la machine à Internet » doit être allumé.
2. « Mesurer » : sans réponse, le relais est en panne. Videz « Adresse du relais » pour reprendre celui d'origine, ou mettez-en un autre.
3. Dans un terminal : `curl -I https://example.com`.
4. `ssh` ou un port inhabituel ? Le relais du projet [n'ouvre que le web](linux.md#réseau).
5. Un nœud de sortie Tailscale éteint coupe Internet : retirez-le.

## Forge

Ses messages sont expliqués dans [son guide](forge.md#les-messages). Si l'aperçu échoue encore après une longue installation, ouvrez un terminal dans le projet et lancez `rm -rf node_modules && bun install`.

**Une image ou une police d'un autre site ne s'affiche pas** dans l'aperçu : ce site n'autorise pas son usage ailleurs. Demandez à l'agent de copier le fichier dans le projet.

## Terminal

| Problème | Solution |
|---|---|
| L'affichage est figé ou vide | Fermez et rouvrez l'onglet ; sinon « Réglages → Performances → Terminal dessiné par la carte graphique » (**ce réglage ferme les sessions ouvertes**) |
| Un raccourci du bureau ne répond pas | Cliquez hors du terminal |
| `permission denied` avec `apt` | `sudo apt …` |
| `command not found: g++` | `sudo apt install g++` |

## Applications Linux

- **La fenêtre tarde** : une à deux minutes la première fois pour les plus grosses.
- **Un cadre noir** reste après un redémarrage : fermez-le, relancez l'app.
- **« Le disque de la machine est plein. »** : « Réglages → Stockage → Taille maximale ».
- **PostgreSQL, Valkey ou nginx** ne redémarrent pas avec Linux : « Ouvrir » dans le Catalogue.

## Repartir de zéro

Du plus léger au plus radical, dans « Réglages » :

1. « Apparence → Rétablir l'apparence d'origine ». Si des effets reviennent, éteignez aussi « Personnalisation → Données en direct ».
2. « Avancé → Rétablir les réglages d'origine ».
3. « Stockage → Tout effacer » : supprime vos fichiers Linux. [Sauvegardez](linux.md#sauvegarder) avant.

## Demander de l'aide

Ouvrez un ticket sur [GitHub](https://github.com/TheSamLePirate/unkernelos/issues) avec votre navigateur et sa version, ce que vous faisiez, et le message exact. Relisez le journal avant de le joindre : il peut contenir une clé.
