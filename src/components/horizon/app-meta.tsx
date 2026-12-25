/**
 * What the shell shows for an app: French name, one plain sentence, icon and
 * colour. The catalog (wm-store) stays the source for what exists; an app that
 * is not described here still shows, with its catalog texts.
 */
import {
  Activity,
  AppWindow,
  BookOpen,
  Bot,
  Box,
  Braces,
  Cable,
  Code2,
  Cpu,
  Database,
  Download,
  FileText,
  Film,
  FolderOpen,
  Gem,
  GitBranch,
  Globe,
  Hammer,
  Monitor,
  Music2,
  Network,
  PenTool,
  Radar,
  Send,
  Server,
  Settings2,
  Sigma,
  Sparkles,
  Store,
  SwatchBook,
  Terminal,
  Waves,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import React from "react";
import { APP_CATALOG, type AppId, type WindowInstance } from "../../wm/wm-store.ts";

/** Muted colours taken from the landscape. */
export type Hue = "sand" | "lake" | "moss" | "clay" | "dusk" | "slate";
export type AppGroup = "create" | "daily" | "code" | "system" | "lab";

export interface AppMeta {
  readonly name: string;
  readonly about: string;
  readonly icon: LucideIcon;
  readonly hue: Hue;
  readonly group: AppGroup;
  /** Other words people may search for. */
  readonly words?: string;
}

export const APP_GROUPS: readonly { readonly id: AppGroup; readonly label: string }[] = [
  { id: "create", label: "Créer" },
  { id: "daily", label: "Au quotidien" },
  { id: "code", label: "Développer" },
  { id: "system", label: "Système" },
  { id: "lab", label: "Laboratoire" },
];

const META: Readonly<Record<string, AppMeta>> = {
  forge: { name: "Forge", about: "Décrivez une app : elle est créée, testée et mise en ligne", icon: Hammer, hue: "sand", group: "create", words: "nouvelle application site prompt ia publier" },
  "agent-studio": { name: "Studio d’agents", about: "Travaillez avec Claude Code ou Pi dans un projet", icon: Bot, hue: "moss", group: "create", words: "ia claude pi assistant" },
  "t3-code": { name: "T3 Code", about: "Suivez plusieurs agents de code et leurs coûts", icon: Sparkles, hue: "dusk", group: "create", words: "ia claude codex agents" },
  whiteboard: { name: "Tableau blanc", about: "Dessinez schémas et maquettes", icon: PenTool, hue: "clay", group: "create", words: "dessin croquis sketch" },
  notes: { name: "Notes", about: "Écrivez et retrouvez vos notes", icon: FileText, hue: "sand", group: "daily", words: "texte markdown" },

  explorer: { name: "Fichiers", about: "Parcourez, envoyez et récupérez vos fichiers", icon: FolderOpen, hue: "lake", group: "daily", words: "dossiers explorateur upload" },
  preview: { name: "Navigateur", about: "Allez sur le web et voyez vos apps tourner", icon: Globe, hue: "lake", group: "daily", words: "web internet chromium apercu" },
  music: { name: "Musique", about: "Écoutez votre collection", icon: Music2, hue: "moss", group: "daily", words: "sonora mp3 son" },
  "media-studio": { name: "Médias", about: "Vidéos, images, PDF et enregistrement d’écran", icon: Film, hue: "clay", group: "daily", words: "video photo capture camera" },
  "app-store": { name: "Catalogue", about: "Ajoutez des apps et des modèles de projet", icon: Store, hue: "dusk", group: "daily", words: "store installer magasin" },

  terminal: { name: "Terminal", about: "Tapez des commandes Linux", icon: Terminal, hue: "slate", group: "code", words: "kitty shell console bash" },
  ide: { name: "Éditeur", about: "Modifiez le code de vos projets", icon: Code2, hue: "dusk", group: "code", words: "ide code vscode" },
  git: { name: "Git", about: "Enregistrez vos versions et publiez sur GitHub", icon: GitBranch, hue: "clay", group: "code", words: "github commit push pages" },
  services: { name: "Serveurs", about: "Lancez vos serveurs et lisez leurs journaux", icon: Server, hue: "moss", group: "code", words: "services daemon logs bun vite" },
  database: { name: "Bases de données", about: "Explorez et interrogez vos bases SQLite", icon: Database, hue: "lake", group: "code", words: "sql sqlite" },
  "api-client": { name: "Requêtes web", about: "Testez une API", icon: Send, hue: "lake", group: "code", words: "http api rest client" },
  "network-inspector": { name: "Trafic réseau", about: "Voyez les requêtes reçues par vos serveurs", icon: Radar, hue: "lake", group: "code", words: "http inspecteur network" },
  "dev-utils": { name: "Boîte à outils", about: "JSON, regex, dates, couleurs, comparaison de textes", icon: Wrench, hue: "moss", group: "code", words: "json jwt base64 uuid" },
  automations: { name: "Automatisations", about: "Enchaînez des actions à intervalle régulier ou sur un événement", icon: Zap, hue: "sand", group: "code", words: "workflow raccourcis cron" },
  "agent-swarm": { name: "Équipe d’agents", about: "Faites travailler plusieurs agents en parallèle", icon: Network, hue: "dusk", group: "code", words: "swarm claude pi" },
  notebook: { name: "Carnet de calcul", about: "Mêlez texte, code et graphiques", icon: BookOpen, hue: "clay", group: "code", words: "notebook jupyter python" },

  settings: { name: "Réglages", about: "Apparence, mémoire, réseau, clés", icon: Settings2, hue: "slate", group: "system", words: "parametres preferences configuration settings" },
  "mod-studio": { name: "Personnalisation", about: "Thèmes, bureaux, extensions", icon: SwatchBook, hue: "dusk", group: "system", words: "mods themes bureau 3d" },
  monitor: { name: "Moniteur", about: "Processeur, mémoire et journal du système", icon: Activity, hue: "moss", group: "system", words: "cpu ram dmesg performance" },
  processes: { name: "Processus", about: "Voyez ce qui tourne et arrêtez-le", icon: Cpu, hue: "clay", group: "system", words: "taches kill ports" },
  toolchain: { name: "Outils à installer", about: "Python, Node, Bun, Claude Code…", icon: Download, hue: "lake", group: "system", words: "toolchain paquets git gh" },
  screen: { name: "Écran Linux", about: "L’affichage graphique de la machine", icon: Monitor, hue: "slate", group: "system", words: "framebuffer fb0 display" },
  "agent-api": { name: "Pont des agents", about: "Ce que les agents peuvent faire sur le système", icon: Cable, hue: "slate", group: "system", words: "osctl mcp api" },
  "rune-settings": { name: "Réglages Rune", about: "Les réglages, en application Rust native", icon: Gem, hue: "slate", group: "lab", words: "rust liquid metal" },

  "proof-studio": { name: "Preuves", about: "Démontrez pas à pas avec Poule", icon: Sigma, hue: "dusk", group: "lab", words: "logique coq poule maths" },
  microml: { name: "microML", about: "Suivez la compilation d’un petit OCaml", icon: Braces, hue: "sand", group: "lab", words: "ocaml compilateur" },
  "shader-synth": { name: "Images et sons", about: "Créez des effets visuels et des sons en direct", icon: Waves, hue: "clay", group: "lab", words: "shader webgpu synth wgsl" },
  "gl-window": { name: "Fenêtre 3D", about: "La sortie 3D des programmes Linux", icon: Box, hue: "lake", group: "lab", words: "opengl virgl kms" },
};

export function appMeta(id: AppId): AppMeta {
  const known = META[id];
  if (known) return known;
  const def = APP_CATALOG[id];
  return { name: def?.shortTitle ?? id, about: def?.description ?? "", icon: AppWindow, hue: "slate", group: "daily" };
}

/** Apps a person can open; the other two only exist through a program. */
export const launchableApps = (): AppId[] =>
  (Object.keys(APP_CATALOG) as AppId[]).filter((id) => id !== "wayland-surface" && id !== "custom-app");

/** A window's name: its document if it has one, else the app's French name. */
export function windowTitle(win: WindowInstance, surfaceTitle?: string): string {
  const title = surfaceTitle ?? win.title;
  return title === APP_CATALOG[win.appId]?.title ? appMeta(win.appId).name : title;
}

export function AppIcon({ id, size = 44, className = "" }: { id: AppId; size?: number; className?: string }) {
  const { icon: Icon, hue } = appMeta(id);
  return (
    <span
      className={"hz-app-icon " + className}
      data-hue={hue}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.27) }}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.52)} strokeWidth={1.7} />
    </span>
  );
}

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f’']/g, "").toLowerCase();

/** 0: no match; higher is better. Accents and case do not count; every word must be found. */
export function matchScore(query: string, name: string, more = ""): number {
  const q = plain(query).trim();
  if (!q) return 1;
  const n = plain(name);
  if (n.startsWith(q)) return 4;
  if (n.split(/[\s-]+/).some((w) => w.startsWith(q))) return 3;
  if (n.includes(q)) return 2;
  const all = n + " " + plain(more);
  return q.split(/\s+/).every((w) => all.includes(w)) ? 1 : 0;
}
