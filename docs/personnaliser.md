# Personnaliser

Deux endroits : **« Réglages → Apparence »** pour les choix courants, l'app **« Personnalisation »** pour aller plus loin.

## Sans code

| Vous voulez | Où |
|---|---|
| Couleurs, clair ou sombre, fond, taille du texte | Réglages → Apparence → Thème |
| Un bureau complet (Windows 95, GNOME, macOS…) | Personnalisation → Bureaux |
| Curseur, particules, sons, coins de l'écran | Réglages → Apparence → Effets et sons |
| Effets prêts à l'emploi (scanlines, néon, vignette…) | Personnalisation → Extensions |
| Horloge, météo, Pomodoro… sur le bureau | Personnalisation → Widgets |
| Un bureau en 3D | Réglages → Apparence → Bureau 3D |

« Enregistrer mon bureau actuel » en fait un bureau à vous. Il garde couleurs, fond, barres, extensions et widgets, mais pas les animations de fenêtres.

Tous les bureaux autres qu'Horizon, et tout réglage de cadre, de barre ou d'animation de fenêtre, passent au **bureau classique**. « Revenir à Horizon » est en bas à droite.

### Les 17 bureaux

| Famille | Bureaux (identifiant pour `mod.variant.apply`) |
|---|---|
| Horizon | `horizon` |
| Windows | `windows-95`, `windows-xp`, `windows-11` |
| Linux | `linux-xfce-lxde`, `linux-gnome-47`, `linux-kde-plasma`, `linux-hyprland-i3`, `linux-compiz-beryl` (3D) |
| Apple | `macos-tahoe-liquid`, `macos-aqua-classic`, `ios-ipados-springboard`, `vision-spatial-3d` (3D) |
| Autres | `unkernel-default`, `brutalist-swiss`, `cyberpunk-2099` (3D), `zen-tokyo-bonsai` (3D) |

En 3D : Z Q S D ou les flèches pour bouger, Espace et C pour monter et descendre, R pour revenir au départ. Les paysages et les photos viennent d'Internet ([lesquels](confidentialite.md#ce-que-voit-le-réseau)).

### Partager une apparence

« Autres actions → Enregistrer dans un fichier » crée un `.json` qui contient tout, **y compris le code de vos données en direct**. Retirez-en les clés d'API avant de le partager.

> **Un fichier d'apparence peut contenir des programmes.** Ils arrivent **éteints**, et un message dit combien. Allumés, ils ont accès à vos comptes : lisez leur code dans « Données en direct » avant.

## Avec du code

### CSS

« Réglages → Apparence → Mods et widgets → CSS personnel ». Points d'accroche stables, valables dans tous les bureaux : `.glass-surface`, `.glass-surface-focused`, `.glass-dock`, `.glass-bar`, `[data-unkernel-titlebar]`.

```css
.glass-dock { border-radius: 24px; }
[data-unkernel-titlebar] { font-weight: 600; }
```

### Fond animé

« Personnalisation → Fonds animés ». Écrivez une fonction WGSL :

```wgsl
fn renderCustom(uv: vec2<f32>, aspect: f32, t: f32, px: vec2<f32>) -> vec3<f32> {
  let onde = 0.5 + 0.5 * sin(uv.x * 6.0 + t + u.cpu * 4.0);
  return mix(vec3(0.05, 0.12, 0.16), vec3(0.85, 0.77, 0.6), onde * u.daylight);
}
```

Une erreur s'affiche et l'ancien fond reste. Valeurs disponibles, dans cet ordre :

`u.time`, `u.width`, `u.height`, `u.mode`, `u.cpu`, `u.gpu`, `u.ram`, `u.disk` (0 à 1), `u.procs`, `u.tokens`, `u.daylight`, `u.temp`, `u.mouseX`, `u.mouseY`, `u.rain`, `u.agentActive`, `u.custom0` à `u.custom3`.

### Widget

Un fichier HTML isolé, sans accès au bureau. Il reçoit chaque seconde un message avec l'état de la machine :

```html
<b id="c">–</b> % de processeur
<script>
  addEventListener("message", (e) => {
    if (e.data?.source === "unkernelos-widget-telemetry") c.textContent = Math.round(e.data.cpu);
  });
</script>
```

### Données en direct

« Personnalisation → Données en direct » relie des mesures à l'apparence.

| Élément | Rôle | Exemple |
|---|---|---|
| **Source** | produit des valeurs à intervalle régulier : `shell`, `python`, `bun`, `node`, `http` ou `js` | `echo '{"libre": 42}'` avec le préfixe `disque` donne `disque.libre` |
| **Liaison** | calcule un réglage à partir de valeurs | `lerpColor("#d9c49a", "#e0705a", sig("sys.cpu") / 100)` vers `theme.accentPrimary` |
| **Script** | du JavaScript répété toutes les 250 ms ou plus | `if (sig("sys.ram") > 90) await os.call("system.notify", { title: "Mémoire", message: "Presque pleine" })` |
| **Affichage** | du HTML, une page ou un canevas sur le bureau | `Processeur : {{sys.cpu}} %` |

**Éteignez une source ou un script avant de le modifier** : allumé, il s'exécute [pendant que vous tapez](AUDIT.md#e16).

Mesures fournies : `sys.cpu`, `ram`, `disk`, `procs`, `load`, `gpu`, `fps`, `windows`, `ports` ; `time.hour`, `minute`, `second`, `daylight`, `phase` ; `agent.calls`, `tokens`, `active` ; `input.mouseX`, `mouseY` ; `weather.*` ; `t3.*`.

- `sys.gpu` est une estimation, pas une charge.
- `agent.tokens` compte la taille des appels au bureau, **pas** la consommation d'un modèle.
- `weather.*` vaut 18 °C tant que la source « météo » est éteinte.

En CSS, `sys.cpu` devient `var(--sig-sys-cpu)`. Dans un calcul : `sig`, `sigRaw`, `clamp`, `lerp`, `mapRange`, `smoothstep`, `lerpColor`, `hsl`.

Emplacements d'un affichage : `wallpaper`, `desktop`, `overlay`, `topbar`, `dock`, `titlebar`, `3d-panel`.

### Qui a quels droits

| Élément | Accès |
|---|---|
| Script, source `js`, liaison, affichage HTML ou canevas | **tout** : le bureau, vos clés, Linux |
| Source `shell`, `python`, `bun`, `node` | Linux et ses clés |
| Extension CSS | l'apparence ; peut appeler une adresse extérieure |
| Mini-app | isolée ; l'[API](api.md#permissions) après votre accord |
| Widget, fond animé | rien |

## Depuis un agent

Tout ce qui précède a une méthode `mod.*` dans la [référence](api-reference.md#apparence).

```bash
osctl call mod.variant.apply '{"id":"linux-gnome-47"}'
osctl call mod.css.set '{"id":"mon-css","css":".glass-dock{border-radius:24px}","enabled":true}'
osctl call mod.reset '{}'
```

`mod.reset` remet tout à zéro, données en direct comprises. Le bouton « Apparence d'origine », lui, les laisse tourner.
