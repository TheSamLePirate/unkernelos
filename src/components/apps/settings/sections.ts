/** The sections of Settings, the names older links use for them, and what the search finds. */
import type { AppearancePart } from "./Appearance.tsx";

export type SectionId = "performance" | "accounts" | "network" | "storage" | "devices" | "graphics" | "appearance" | "advanced";

/** Where a link can point: a section, or a name from before the sections were rearranged. */
export type SettingsTab = SectionId | "compute" | "credentials" | "desktop3d" | "windows-dock" | "eyecandy" | "mods-widgets";

export interface Place {
  readonly section: SectionId;
  readonly part?: AppearancePart;
}

const FORMER: Readonly<Record<string, Place>> = {
  compute: { section: "performance" },
  credentials: { section: "accounts" },
  desktop3d: { section: "appearance", part: "3d" },
  "windows-dock": { section: "appearance", part: "windows" },
  eyecandy: { section: "appearance", part: "effects" },
  "mods-widgets": { section: "appearance", part: "mods" },
};

export const SECTIONS: readonly { readonly id: SectionId; readonly label: string; readonly about: string }[] = [
  { id: "performance", label: "Performances", about: "Profil, mémoire" },
  { id: "accounts", label: "Comptes", about: "Claude, GitHub, clés" },
  { id: "network", label: "Réseau", about: "Internet, Tailscale" },
  { id: "storage", label: "Stockage", about: "Disque, sauvegarde" },
  { id: "devices", label: "Appareils", about: "Caméra, USB, série" },
  { id: "graphics", label: "Graphismes", about: "3D, vidéo, écran" },
  { id: "appearance", label: "Apparence", about: "Thème, fond, effets" },
  { id: "advanced", label: "Avancé", about: "Système, moteur" },
];

export const placeOf = (tab: string | undefined): Place => {
  if (tab && FORMER[tab]) return FORMER[tab];
  const known = SECTIONS.find((s) => s.id === tab);
  return { section: known?.id ?? "performance" };
};

/** [label on the page, other words people use]. The label finds the setting once its section is open. */
type Entry = readonly [label: string, words?: string];
const INDEX: readonly { readonly place: Place; readonly entries: readonly Entry[] }[] = [
  {
    place: { section: "performance" },
    entries: [
      ["Profil", "vitesse rapide lent économe batterie auto performance"],
      ["Mémoire", "ram"],
      ["Processeurs", "cpu coeurs smp"],
      ["Mémoire de secours", "swap zram zswap"],
      ["Pause automatique", "veille suspendre inactivité batterie"],
      ["Flou des fenêtres", "verre blur"],
      ["Terminal dessiné par la carte graphique", "webgpu"],
    ],
  },
  {
    place: { section: "accounts" },
    entries: [
      ["Agent par défaut", "claude codex antigravity grok pi forge"],
      ["Claude Code", "anthropic abonnement pro max connexion version"],
      ["Codex", "openai chatgpt abonnement connexion version"],
      ["Antigravity", "google gemini agy connexion version"],
      ["Grok Build", "xai supergrok connexion version"],
      ["Pi", "agent libre copilot openrouter connexion version"],
      ["Versions", "mise à jour agent update"],
      ["Mettre les agents à jour tout seuls", "automatique update"],
      ["Compte", "github connexion login"],
      ["Jeton d’accès", "github token pat"],
      ["Nom sur les commits", "git auteur user.name"],
      ["E-mail sur les commits", "git mail user.email"],
      ["Anthropic", "clé claude key api"],
      ["OpenAI", "clé gpt chatgpt codex key api"],
      ["Google Gemini", "clé key api"],
      ["xAI", "clé grok key api"],
      ["OpenRouter", "clé key api"],
      ["Jeton d’abonnement Claude", "pro max oauth setup-token anthropic"],
      ["Autorisations de Claude", "permission demander bypass"],
    ],
  },
  {
    place: { section: "network" },
    entries: [
      ["Relier la machine à Internet", "réseau connexion hors ligne"],
      ["Adresse du relais", "proxy wisp wss serveur confidentialité"],
      ["Temps de réponse", "latence ping lenteur test"],
      ["npm et PyPI en direct", "pip paquets téléchargement"],
      ["Tailscale", "vpn réseau privé tailnet nœud de sortie exit node"],
    ],
  },
  {
    place: { section: "storage" },
    entries: [
      ["Occupation", "place espace libre plein"],
      ["Dans le navigateur", "quota persistant protéger"],
      ["Type de stockage", "opfs indexeddb rapide déplacer migrer"],
      ["Taille maximale", "agrandir disque go"],
      ["Copie de Linux", "hors ligne sans connexion avion télécharger cache"],
      ["Reprendre là où vous en étiez", "suspendre reprise session"],
      ["Télécharger une sauvegarde", "exporter backup"],
      ["Restaurer une sauvegarde", "importer backup"],
      ["Effacer le disque de la machine", "réinitialiser supprimer remise à zéro"],
      ["Redémarrer la machine", "reboot relancer"],
    ],
  },
  {
    place: { section: "devices" },
    entries: [
      ["Caméra", "webcam vidéo"],
      ["Micro", "microphone enregistrer"],
      ["Permettre les appareils de cet ordinateur", "matériel"],
      ["Ports série", "arduino esp32 pico usb serial tty"],
      ["USB", "clé appareil lsusb"],
      ["Bluetooth", "ble capteur sans fil"],
    ],
  },
  {
    place: { section: "graphics" },
    entries: [
      ["Fenêtres Linux sur le bureau", "wayland firefox"],
      ["Carte graphique virtuelle", "gpu virtio"],
      ["OpenGL", "3d jeu virgl gl"],
      ["Vulkan", "webgpu 3d"],
      ["Vidéo accélérée", "vaapi webcodecs"],
      ["Son de la machine", "audio volume muet"],
      ["Définition", "résolution écran"],
      ["Agrandissement", "pixels crt net"],
    ],
  },
  {
    place: { section: "appearance", part: "theme" },
    entries: [
      ["Bureau", "horizon classique mode"],
      ["Luminosité", "clair sombre dark light nuit"],
      ["Moins d’animations", "mouvement accessibilité"],
      ["Couleurs", "thème accent"],
      ["Opacité des fenêtres", "transparence"],
      ["Fond d’écran", "wallpaper image photo"],
      ["Terminal", "couleurs kitty"],
      ["Taille du texte", "police terminal"],
    ],
  },
  {
    place: { section: "appearance", part: "windows" },
    entries: [["Bureau complet", "windows macos linux variante"], ["Style des fenêtres", "bordure décor"], ["Ranger les fenêtres ouvertes", "grille mosaïque"], ["Barre des applications", "dock taskbar"], ["Barre du haut", "topbar"], ["Icônes", "bureau"], ["Widgets", "horloge météo"]],
  },
  {
    place: { section: "appearance", part: "effects" },
    entries: [["Vitesse des animations"], ["Lumière chaude", "night shift nuit bleu"], ["Rendu des couleurs", "contraste noir et blanc"], ["Sons de l’interface", "bruit clic"], ["Souris", "pointeur curseur halo"], ["Particules", "neige pluie"], ["Coins de l’écran", "hot corners"], ["Images par seconde et mémoire", "fps"]],
  },
  { place: { section: "appearance", part: "mods" }, entries: [["Mods", "extension personnaliser"], ["CSS personnel", "style"], ["Toute l’apparence dans un fichier", "exporter importer"], ["Apparence d’origine", "réinitialiser"]] },
  { place: { section: "appearance", part: "3d" }, entries: [["Bureau 3D", "spatial scène"], ["Paysage", "océan terre lune"]] },
  {
    place: { section: "advanced" },
    entries: [
      ["Système Linux", "debian alpine distribution"],
      ["Démarrage de secours", "safe mode réparer panne"],
      ["Options du noyau", "cmdline append boot"],
      ["Traduire le code en WebAssembly (JIT)", "vitesse wasm"],
      ["Rétablir les réglages d’origine", "réinitialiser défaut"],
      ["Oublier les comptes et les clés", "supprimer secrets déconnexion"],
    ],
  },
];

export interface Hit {
  readonly place: Place;
  readonly label: string;
}
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/œ/g, "oe").toLowerCase();

/** Settings whose name or words hold every word typed; those whose name does come first. */
export function searchSettings(query: string): Hit[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const byName: Hit[] = [];
  const byWord: Hit[] = [];
  for (const { place, entries } of INDEX) {
    const section = plain(SECTIONS.find((s) => s.id === place.section)!.label);
    for (const [label, more = ""] of entries) {
      const name = plain(label);
      const all = `${name} ${plain(more)} ${section}`;
      if (words.every((w) => name.includes(w))) byName.push({ place, label });
      else if (words.every((w) => all.includes(w))) byWord.push({ place, label });
    }
  }
  return [...byName, ...byWord];
}
