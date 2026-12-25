/** How the desktop looks: theme, windows and bars, effects, mods, the 3D desktop. */
import { Download, Play, RotateCcw, Upload, Wand2 } from "lucide-react";
import React, { useRef, useState } from "react";
import {
  BUILTIN_VARIANTS,
  HDRI_PRESETS,
  modStore,
  ULTRA_HD_BACKDROPS,
  useMods,
  type AmbientParticlesKind,
  type ColorProfileKind,
  type CursorTrailKind,
  type Desktop3dSceneKind,
  type DockStyleKind,
  type HotCornerAction,
  type TaskbarModeKind,
  type TopBarStyleKind,
  type WindowDecoratorStyle,
  type WindowOpenAnimKind,
} from "../../../core/mod-store.ts";
import { OS_THEMES, WALLPAPER_SHADERS } from "../../../core/os-themes.ts";
import { reactiveEngine, useReactiveMod } from "../../../core/reactive-mod-engine.ts";
import type { KittyThemeId, OsThemeId, WallpaperShaderId } from "../../../core/schema.ts";
import { uiSounds, type SoundProfileId } from "../../../core/ui-sounds.ts";
import { spatial3dBridge, type Spatial3dLayoutKind } from "../../../gpu/spatial-3d-bridge.ts";
import { KITTY_THEMES } from "../../../gpu/webgpu-terminal.ts";
import { useWm, wmStore, type GridLayoutMode } from "../../../wm/wm-store.ts";
import { setHorizonPref, useHorizonPrefs } from "../../horizon/prefs.ts";
import { Button, ConfirmButton, Row, Section, Segmented, SelectRow, SliderRow, TextRow, ToggleRow } from "./kit.tsx";
import { updateConfig, useConfig } from "./use-config.ts";

export type AppearancePart = "theme" | "windows" | "effects" | "mods" | "3d";
export const APPEARANCE_PARTS: readonly { readonly value: AppearancePart; readonly label: string }[] = [
  { value: "theme", label: "Thème" },
  { value: "windows", label: "Fenêtres et barres" },
  { value: "effects", label: "Effets et sons" },
  { value: "mods", label: "Mods et widgets" },
  { value: "3d", label: "Bureau 3D" },
];

const SAND = BUILTIN_VARIANTS[0];

const opts = <T extends string>(o: Readonly<Record<T, string>>) => (Object.entries(o) as [T, string][]).map(([value, label]) => ({ value, label }));
const percent = (v: number) => `${Math.round(v * 100)} %`;
const px = (v: number) => `${v} px`;
const times = (v: number) => `× ${v.toFixed(1).replace(".", ",")}`;

const DECORATORS = opts<WindowDecoratorStyle>({
  macos: "macOS Sequoia",
  "macos-classic": "macOS Aqua",
  "visionos-glass": "visionOS",
  "windows-11": "Windows 11",
  "windows-xp": "Windows XP",
  "windows-95": "Windows 95",
  "gnome-adwaita": "GNOME",
  "kde-breeze": "KDE Plasma",
  "xfce-lxde": "Xfce",
  "compiz-emerald": "Compiz",
  "tiling-i3": "i3",
  "cyber-hud": "Cyberpunk",
  "minimal-swiss": "Minimal",
  "floating-zen": "Zen",
} as Record<WindowDecoratorStyle, string>);
const TASKBARS = opts<TaskbarModeKind>({
  dock: "Dock flottant",
  win11: "Windows 11",
  winxp: "Windows XP",
  win95: "Windows 95",
  "kde-plasma": "KDE Plasma",
  "xfce-lxde": "Xfce",
  "ios-springboard": "iPad",
  "visionos-ornament": "visionOS",
} as Record<TaskbarModeKind, string>);
const DOCKS = opts<DockStyleKind>({
  "floating-glass": "Verre",
  "full-taskbar": "Barre pleine largeur",
  "minimal-pill": "Pilule",
  "cyber-rail": "Néon",
  hidden: "Masqué",
} as Record<DockStyleKind, string>);
const TOPBARS = opts<TopBarStyleKind>({
  glass: "Verre",
  "floating-pills": "Pilules",
  gnome: "GNOME",
  ios: "iPhone",
  retro: "Rétro",
  minimal: "Fine",
  hidden: "Masquée",
} as Record<TopBarStyleKind, string>);
const CORNER_ACTIONS = opts<HotCornerAction>({
  none: "Rien",
  "mission-control": "Voir toutes les fenêtres",
  launcher: "Ouvrir les applications",
  "command-palette": "Rechercher ou agir",
  "desktop-3d": "Bureau 3D",
  "grid-tile": "Ranger les fenêtres",
  "minimize-all": "Montrer le bureau",
  "lock-screen": "Verrouiller",
} as Record<HotCornerAction, string>);
const COLORS = opts<ColorProfileKind>({
  neutral: "Naturelles",
  "oled-vivid": "Vives",
  "cinema-warm": "Chaudes",
  "nordic-cool": "Froides",
  "cyber-hdr": "Très contrastées",
  "monochrome-ink": "Noir et blanc",
} as Record<ColorProfileKind, string>);
const SOUNDS = opts<SoundProfileId>({
  crystal: "Cristal",
  mechanical: "Clavier mécanique",
  "synth-retro": "Synthé rétro",
  "zen-wood": "Bois",
  silent: "Silencieux",
} as Record<SoundProfileId, string>);
const SCENES = opts<Desktop3dSceneKind>({
  "ocean-sunset": "Océan au coucher du soleil",
  "alpine-fjord": "Fjord",
  "earth-orbit": "Autour de la Terre",
  "jupiter-orbit": "Autour de Jupiter",
  "lunar-horizon": "Sur la Lune",
  "aurora-fjord": "Aurores boréales",
} as Record<Desktop3dSceneKind, string>);
const LAYOUTS = opts<Spatial3dLayoutKind>({
  "curved-cockpit": "En arc",
  "spatial-grid": "En mur",
  "compiz-cube": "En cube",
  "studio-desk": "Écran central et ailes",
  "gallery-ring": "En anneau",
} as Record<Spatial3dLayoutKind, string>);

const Theme: React.FC = () => {
  const cfg = useConfig();
  const mods = useMods();
  const { horizonEnabled } = useWm();
  // Horizon draws its own landscape unless a system wallpaper is asked for.
  const system = !horizonEnabled || mods.wallpaperMode === "system";
  const theme = mods.theme.enabled;
  const { light, reduced } = useHorizonPrefs();
  return (
    <>
      <Section title="Bureau" intro="Changer de bureau garde vos fenêtres ouvertes.">
        <div className="set-choices">
          {[
            { on: true, name: "Horizon", about: "Le bureau d’unkernelOS." },
            { on: false, name: "Classique", about: "Dock ou barre des tâches, décors et 3D au choix." },
          ].map((d) => (
            <button key={d.name} type="button" className="set-choice" aria-pressed={horizonEnabled === d.on} onClick={() => wmStore.setHorizonEnabled(d.on)}>
              <span className="set-choice-name">{d.name}</span>
              <span className="uk-muted uk-small">{d.about}</span>
            </button>
          ))}
        </div>
        <div style={{ height: 10 }} />
        {horizonEnabled ? (
          <Row label="Luminosité" wide>
            <Segmented label="Luminosité" value={light ? "light" : "dark"} options={[{ value: "dark", label: "Sombre" }, { value: "light", label: "Clair" }]} onChange={(v) => setHorizonPref({ light: v === "light" })} />
          </Row>
        ) : null}
        <ToggleRow label="Moins d’animations" checked={reduced} onChange={(v) => setHorizonPref({ reduced: v })} />
      </Section>

      <Section title="Couleurs">
        <div className="set-choices" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))" }}>
          <button
            type="button"
            className="set-choice"
            aria-pressed={theme && mods.theme.accentPrimary === SAND.theme.accentPrimary}
            onClick={() => modStore.setTheme(SAND.theme)}
          >
            <span className="set-swatches" aria-hidden>
              {SAND.swatches.map((hex) => (
                <i key={hex} style={{ background: hex }} />
              ))}
            </span>
            Sable (par défaut)
          </button>
          {(Object.keys(OS_THEMES) as OsThemeId[]).map((id) => {
            const t = OS_THEMES[id];
            return (
              <button
                key={id}
                type="button"
                className="set-choice"
                aria-pressed={cfg.osTheme === id && !theme}
                onClick={() => {
                  modStore.setTheme({ enabled: false });
                  modStore.setBackdropImage(null);
                  modStore.setActiveShaderMod(null);
                  updateConfig({ osTheme: id, wallpaperShader: t.defaultShader });
                }}
              >
                <span className="set-swatches" aria-hidden>
                  {t.swatches.map((hex) => (
                    <i key={hex} style={{ background: hex }} />
                  ))}
                </span>
                {t.name}
              </button>
            );
          })}
        </div>
        <div style={{ height: 12 }} />
        <ToggleRow label="Mes propres couleurs" checked={theme} onChange={(enabled) => modStore.setTheme({ enabled })} />
        {theme ? (
          <>
            <Row label="Couleur principale" hint="Boutons, liens, sélection.">
              <input type="color" className="set-color" aria-label="Couleur principale" value={mods.theme.accentPrimary} onChange={(e) => modStore.setTheme({ accentPrimary: e.target.value })} />
            </Row>
            <Row label="Couleur secondaire">
              <input type="color" className="set-color" aria-label="Couleur secondaire" value={mods.theme.accentSecondary} onChange={(e) => modStore.setTheme({ accentSecondary: e.target.value })} />
            </Row>
          </>
        ) : null}
        <SliderRow
          label="Opacité des fenêtres"
          min={45}
          max={95}
          step={1}
          value={Math.round((theme ? mods.theme.glassOpacity : cfg.glassOpacity) * 100)}
          format={(v) => `${v} %`}
          onChange={(v) => {
            updateConfig({ glassOpacity: v / 100 });
            if (theme) modStore.setTheme({ glassOpacity: v / 100 });
          }}
        />
        {theme ? <SliderRow label="Flou des fenêtres" min={8} max={48} step={2} value={mods.theme.blurPx} format={px} onChange={(blurPx) => modStore.setTheme({ blurPx })} /> : null}
      </Section>

      <Section title="Fond d’écran">
        <div className="set-pics">
          {horizonEnabled ? (
            <button type="button" className="set-pic" aria-pressed={!system} onClick={() => modStore.setWallpaperMode("horizon")}>
              <span style={{ background: "linear-gradient(#17303d, #2d5561 60%, #1c333b 61%)" }} />
              <span>Paysage Horizon</span>
            </button>
          ) : null}
          {ULTRA_HD_BACKDROPS.map((b) => (
            <button key={b.id} type="button" className="set-pic" aria-pressed={system && mods.activeBackdropImageId === b.id} onClick={() => modStore.setBackdropImage(b.id)}>
              <img src={b.url} alt="" crossOrigin="anonymous" loading="lazy" decoding="async" />
              <span>{b.name}</span>
            </button>
          ))}
        </div>
        <div style={{ height: 10 }} />
        <TextRow
          label="Une image du web"
          hint="L’adresse d’une image, en https."
          value={mods.customBackdropImageUrl}
          placeholder="https://…/image.jpg"
          onSave={(url) => modStore.setBackdropImage(url ? "custom" : null, url)}
        />
        <ToggleRow
          label="Fond animé"
          hint="Dessiné en continu par la carte graphique."
          checked={cfg.webgpuWallpaper}
          onChange={(webgpuWallpaper) => {
            modStore.setWallpaperMode("system");
            updateConfig({ webgpuWallpaper });
          }}
        />
        {cfg.webgpuWallpaper ? (
          <SelectRow
            label="Animation"
            value={mods.activeShaderModId ? `mod:${mods.activeShaderModId}` : cfg.wallpaperShader}
            options={[
              ...(Object.keys(WALLPAPER_SHADERS) as WallpaperShaderId[]).map((id) => ({ value: id as string, label: WALLPAPER_SHADERS[id].name })),
              ...mods.shaders.map((s) => ({ value: `mod:${s.id}`, label: `${s.name} (mod)` })),
            ]}
            onChange={(v) => {
              modStore.setBackdropImage(null);
              modStore.setWallpaperMode("system");
              if (v.startsWith("mod:")) modStore.setActiveShaderMod(v.slice(4));
              else {
                modStore.setActiveShaderMod(null);
                updateConfig({ wallpaperShader: v as WallpaperShaderId });
              }
            }}
          />
        ) : null}
      </Section>

      <Section title="Terminal">
        <div className="set-pics">
          {(Object.keys(KITTY_THEMES) as KittyThemeId[]).map((id) => {
            const t = KITTY_THEMES[id];
            return (
              <button key={id} type="button" className="set-pic" aria-pressed={cfg.kittyTheme === id} onClick={() => updateConfig({ kittyTheme: id })}>
                <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, height: 40, background: t.bg }}>
                  {t.ansi.slice(1, 7).map((c, i) => (
                    <i key={i} style={{ width: 9, height: 9, borderRadius: "50%", background: c }} />
                  ))}
                </span>
                <span>{t.name}</span>
              </button>
            );
          })}
        </div>
        <div style={{ height: 10 }} />
        <SliderRow label="Taille du texte" min={10} max={22} step={0.5} value={cfg.terminalFontSize} format={(v) => `${String(v).replace(".", ",")} px`} onChange={(terminalFontSize) => updateConfig({ terminalFontSize })} />
      </Section>
    </>
  );
};

const Windows: React.FC = () => {
  const cfg = useConfig();
  const mods = useMods();
  const { horizonEnabled } = useWm();
  const d = mods.decorator;
  const s = mods.shell;
  return (
    <>
      {horizonEnabled ? <p className="uk-muted" style={{ marginBottom: 16 }}>Ces choix sont pour le bureau classique : en changer un l’ouvre.</p> : null}
      <Section title="Bureau complet" intro="Un ensemble de réglages d’un coup.">
        <div className="set-choices" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
          {mods.variants.map((v) => (
            <button key={v.id} type="button" className="set-choice" aria-pressed={mods.activeVariantId === v.id && horizonEnabled === (v.desktopMode === "horizon")} onClick={() => modStore.applyVariant(v.id)}>
              <span className="set-swatches" aria-hidden>
                {v.swatches.map((hex, i) => (
                  <i key={i} style={{ background: hex }} />
                ))}
              </span>
              {v.name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Fenêtres">
        <SelectRow label="Style des fenêtres" value={d.style} options={DECORATORS} onChange={(style) => modStore.setDecorator({ style })} />
        <Row label="Boutons de la fenêtre" wide>
          <Segmented label="Boutons de la fenêtre" value={d.buttonPosition} options={[{ value: "left", label: "À gauche" }, { value: "right", label: "À droite" }]} onChange={(buttonPosition) => modStore.setDecorator({ buttonPosition })} />
        </Row>
        <Row label="Titre" wide>
          <Segmented label="Titre" value={d.titleAlign} options={[{ value: "left", label: "À gauche" }, { value: "center", label: "Au centre" }]} onChange={(titleAlign) => modStore.setDecorator({ titleAlign })} />
        </Row>
        <SliderRow label="Arrondi des angles" min={0} max={32} value={d.radiusPx} format={px} onChange={(radiusPx) => modStore.setDecorator({ radiusPx })} />
        <SliderRow label="Hauteur de la barre de titre" min={26} max={44} value={d.titlebarHeightPx} format={px} onChange={(titlebarHeightPx) => modStore.setDecorator({ titlebarHeightPx })} />
        <SliderRow label="Halo de la fenêtre active" min={0} max={64} step={2} value={d.activeGlowPx} format={px} onChange={(activeGlowPx) => modStore.setDecorator({ activeGlowPx })} />
        <SliderRow label="Opacité des autres fenêtres" min={65} max={100} value={Math.round(d.unfocusedOpacity * 100)} format={(v) => `${v} %`} onChange={(v) => modStore.setDecorator({ unfocusedOpacity: v / 100 })} />
        <ToggleRow label="Trait de couleur sur la barre de titre" checked={d.titlebarAccentBar} onChange={(titlebarAccentBar) => modStore.setDecorator({ titlebarAccentBar })} />
        <ToggleRow label="Numéros de bureau sur les fenêtres" checked={d.showWorkspacePills} onChange={(showWorkspacePills) => modStore.setDecorator({ showWorkspacePills })} />
        <ToggleRow label="Boutons pour ranger à gauche ou à droite" checked={d.showSnapButtons} onChange={(showSnapButtons) => modStore.setDecorator({ showSnapButtons })} />
        <Row label="Ranger les fenêtres ouvertes" stack>
          <div className="uk-actions">
            {(
              [
                ["grid", "En grille"],
                ["split-2", "Deux moitiés"],
                ["master-stack", "Une grande, le reste à côté"],
                ["columns-3", "Trois colonnes"],
                ["cascade", "En cascade"],
              ] as [GridLayoutMode, string][]
            ).map(([mode, label]) => (
              <Button key={mode} onClick={() => wmStore.tileWorkspace(mode)}>
                {label}
              </Button>
            ))}
          </div>
        </Row>
      </Section>
      <Section title="Barres">
        <SelectRow label="Barre des applications" value={s.taskbarMode} options={TASKBARS} onChange={(taskbarMode) => modStore.setShell({ taskbarMode })} />
        <SelectRow label="Style du dock" value={s.dockStyle} options={DOCKS} onChange={(dockStyle) => modStore.setShell({ dockStyle })} />
        <SelectRow label="Barre du haut" value={s.topBarStyle} options={TOPBARS} onChange={(topBarStyle) => modStore.setShell({ topBarStyle })} />
        <TextRow label="Nom affiché en haut" value={s.brandLabel} placeholder="unkernelOS" onSave={(brandLabel) => modStore.setShell({ brandLabel })} />
        <SliderRow label="Taille des icônes du dock" min={80} max={125} step={5} value={Math.round((s.dockIconScale ?? 1) * 100)} format={(v) => `${v} %`} onChange={(v) => modStore.setShell({ dockIconScale: v / 100 })} />
        <SliderRow label="Arrondi du dock" min={0} max={32} step={2} value={s.dockRadiusPx} format={px} onChange={(dockRadiusPx) => modStore.setShell({ dockRadiusPx })} />
        <ToggleRow label="Agrandir les icônes au survol" checked={cfg.dockMagnification} onChange={(dockMagnification) => updateConfig({ dockMagnification })} />
        {cfg.dockMagnification ? (
          <SliderRow label="Force de l’agrandissement" min={0} max={100} step={5} value={Math.round((s.dockMagStrength ?? 0.45) * 100)} format={(v) => `${v} %`} onChange={(v) => modStore.setShell({ dockMagStrength: v / 100 })} />
        ) : null}
        <ToggleRow label="Cacher le dock quand il ne sert pas" checked={Boolean(s.dockAutoHide)} onChange={(dockAutoHide) => modStore.setShell({ dockAutoHide })} />
        <ToggleRow label="Reflet sous le dock" checked={Boolean(s.dockReflection)} onChange={(dockReflection) => modStore.setShell({ dockReflection })} />
      </Section>
      <Section title="Sur le bureau">
        <ToggleRow label="Icônes" checked={s.desktopIcons} onChange={(desktopIcons) => modStore.setShell({ desktopIcons })} />
        <ToggleRow label="Widgets" checked={cfg.desktopWidgets} onChange={(desktopWidgets) => updateConfig({ desktopWidgets })} />
        <ToggleRow label="Horloge et notes" checked={s.showStockWidgets} onChange={(showStockWidgets) => modStore.setShell({ showStockWidgets })} />
        <ToggleRow label="Écran d’accueil façon iPhone" checked={s.springboardHome} onChange={(springboardHome) => modStore.setShell({ springboardHome })} />
        <ToggleRow label="Commandes flottantes façon visionOS" checked={s.visionOrnaments} onChange={(visionOrnaments) => modStore.setShell({ visionOrnaments })} />
      </Section>
    </>
  );
};

const Effects: React.FC = () => {
  const cfg = useConfig();
  const mods = useMods();
  const e = mods.eyeCandy;
  const fx = mods.fx;
  const set = modStore.setEyeCandy.bind(modStore);
  return (
    <>
      <Section title="Confort">
        <SliderRow label="Vitesse des animations" min={0.3} max={2} step={0.1} value={e.motionSpeed} format={times} onChange={(motionSpeed) => set({ motionSpeed })} />
        <SliderRow label="Lumière chaude" hint="Moins de bleu, pour le soir." min={0} max={100} step={5} value={e.nightShiftWarmth} format={(v) => (v ? `${v} %` : "éteinte")} onChange={(nightShiftWarmth) => set({ nightShiftWarmth })} />
        <SelectRow label="Rendu des couleurs" value={e.colorProfile} options={COLORS} onChange={(colorProfile) => set({ colorProfile })} />
      </Section>
      <Section title="Sons">
        <ToggleRow
          label="Sons de l’interface"
          checked={cfg.uiSounds}
          onChange={(v) => {
            uiSounds.setEnabled(v);
            updateConfig({ uiSounds: v });
          }}
        />
        <SelectRow
          label="Timbre"
          value={e.soundProfile}
          options={SOUNDS}
          disabled={!cfg.uiSounds}
          onChange={(soundProfile) => {
            set({ soundProfile });
            uiSounds.setProfile(soundProfile);
            uiSounds.playSnap();
          }}
        />
        <Row label="Écouter">
          <Button icon={Play} disabled={!cfg.uiSounds} onClick={() => uiSounds.playNotify()}>
            Essayer
          </Button>
        </Row>
      </Section>
      <Section title="Fenêtres en mouvement" intro="Sur le bureau classique.">
        <SelectRow
          label="À l’ouverture"
          value={fx.openAnimation}
          options={opts<WindowOpenAnimKind>({ spring: "Ressort", genie: "Génie", zoom: "Zoom", flip3d: "Retournement", fade: "Fondu" } as Record<WindowOpenAnimKind, string>)}
          onChange={(openAnimation) => modStore.setFx({ openAnimation })}
        />
        <ToggleRow label="Fenêtres élastiques" hint="Elles se déforment quand on les déplace." checked={fx.wobblyDrag || mods.shell.compizWobbly} onChange={(on) => {
            modStore.setFx({ wobblyDrag: on });
            modStore.setShell({ compizWobbly: on });
          }} />
        <ToggleRow label="Aspirées par le dock en se réduisant" checked={fx.genieMinimize} onChange={(genieMinimize) => modStore.setFx({ genieMinimize })} />
        <ToggleRow label="Brûlent en se fermant" checked={fx.burnClose} onChange={(burnClose) => modStore.setFx({ burnClose })} />
        <ToggleRow label="S’inclinent au survol" checked={fx.hoverTilt3d} onChange={(hoverTilt3d) => modStore.setFx({ hoverTilt3d })} />
        <ToggleRow label="Transparentes pendant le déplacement" checked={fx.dragGhostOpacity} onChange={(dragGhostOpacity) => modStore.setFx({ dragGhostOpacity })} />
        <ToggleRow label="Assombrir celles du fond" checked={fx.dimInactive} onChange={(dimInactive) => modStore.setFx({ dimInactive })} />
        <ToggleRow label="Bordure de couleurs animée" checked={fx.chromaBorder} onChange={(chromaBorder) => modStore.setFx({ chromaBorder })} />
      </Section>
      <Section title="Souris">
        <ToggleRow label="Halo autour du pointeur" checked={e.cursorSpotlight} onChange={(cursorSpotlight) => set({ cursorSpotlight })} />
        {e.cursorSpotlight ? (
          <>
            <SliderRow label="Taille du halo" min={180} max={620} step={20} value={e.cursorSpotlightSize} format={px} onChange={(cursorSpotlightSize) => set({ cursorSpotlightSize })} />
            <SliderRow label="Force du halo" min={0} max={45} value={Math.round(e.cursorSpotlightOpacity * 100)} format={(v) => `${v} %`} onChange={(v) => set({ cursorSpotlightOpacity: v / 100 })} />
          </>
        ) : null}
        <SelectRow
          label="Traînée du pointeur"
          value={e.cursorTrail}
          options={opts<CursorTrailKind>({ none: "Aucune", aurora: "Aurore", stardust: "Étoiles", "neon-ribbon": "Ruban" } as Record<CursorTrailKind, string>)}
          onChange={(cursorTrail) => set({ cursorTrail })}
        />
        <ToggleRow label="Onde à chaque clic" checked={e.clickRipples} onChange={(clickRipples) => set({ clickRipples })} />
      </Section>
      <Section title="Ambiance">
        <SelectRow
          label="Particules"
          value={e.ambientParticles}
          options={opts<AmbientParticlesKind>({
            none: "Aucune",
            sakura: "Pétales",
            snow: "Neige",
            fireflies: "Lucioles",
            rain: "Pluie",
            "matrix-sparks": "Code qui tombe",
            embers: "Braises",
          } as Record<AmbientParticlesKind, string>)}
          onChange={(ambientParticles) => set({ ambientParticles })}
        />
        {e.ambientParticles !== "none" ? (
          <SliderRow label="Densité des particules" min={0.3} max={2} step={0.1} value={e.ambientParticleDensity} format={percent} onChange={(ambientParticleDensity) => set({ ambientParticleDensity })} />
        ) : null}
        <ToggleRow label="Reflet sur les fenêtres" checked={e.specularSheen} onChange={(specularSheen) => set({ specularSheen })} />
        <ToggleRow label="Lueur au bord de l’écran" checked={e.edgeBreathGlow} onChange={(edgeBreathGlow) => set({ edgeBreathGlow })} />
        <SliderRow label="Grain" min={0} max={100} step={5} value={e.glassGrain} format={(v) => `${v} %`} onChange={(glassGrain) => set({ glassGrain })} />
        <SliderRow label="Bords assombris" min={0} max={80} step={5} value={e.vignetteStrength} format={(v) => `${v} %`} onChange={(vignetteStrength) => set({ vignetteStrength })} />
      </Section>
      <Section title="Coins de l’écran" intro="Ce qui se passe quand la souris touche un coin.">
        {(
          [
            ["topLeft", "En haut à gauche"],
            ["topRight", "En haut à droite"],
            ["bottomLeft", "En bas à gauche"],
            ["bottomRight", "En bas à droite"],
          ] as const
        ).map(([corner, label]) => (
          <SelectRow key={corner} label={label} value={e.hotCorners[corner]} options={CORNER_ACTIONS} onChange={(a) => set({ hotCorners: { ...e.hotCorners, [corner]: a } })} />
        ))}
      </Section>
      <Section title="Informations à l’écran">
        <ToggleRow label="Images par seconde et mémoire" checked={e.showPerfHud} onChange={(showPerfHud) => set({ showPerfHud })} />
        <ToggleRow label="Dimensions pendant le redimensionnement" checked={e.geometryHud} onChange={(geometryHud) => set({ geometryHud })} />
      </Section>
    </>
  );
};

const Mods: React.FC = () => {
  const mods = useMods();
  const reactive = useReactiveMod();
  const picker = useRef<HTMLInputElement>(null);
  const [css, setCss] = useState(mods.userCss);
  const exportPack = () => {
    const url = URL.createObjectURL(new Blob([modStore.exportBundleJson()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `unkernelos-apparence-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  const importPack = async (file: File | undefined) => {
    if (!file) return;
    const res = modStore.importBundleJson(await file.text());
    if (res.ok) {
      setCss(modStore.getSnapshot().userCss);
      wmStore.pushToast("Apparence importée", res.off ? `${res.off} élément${res.off > 1 ? "s" : ""} en direct, resté${res.off > 1 ? "s" : ""} éteint${res.off > 1 ? "s" : ""} : ce sont des programmes. Lisez-les avant de les allumer.` : file.name, res.off ? "warn" : "success");
    } else wmStore.pushToast("Fichier refusé", res.error ?? "Ce n’est pas un fichier d’apparence.", "error");
  };
  return (
    <>
      <Section title="Mods" intro="De petites modifications du bureau, à régler une par une.">
        {mods.mods.map((m) => (
          <React.Fragment key={m.id}>
            <ToggleRow label={m.name} hint={m.description} checked={m.enabled} onChange={(v) => modStore.toggleMod(m.id, v)} />
            {m.enabled
              ? m.params?.map((p) => {
                  const value = m.paramValues?.[p.key] ?? p.defaultValue;
                  return p.type === "color" ? (
                    <Row key={p.key} label={p.label}>
                      <input type="color" className="set-color" aria-label={`${m.name} : ${p.label}`} value={String(value)} onChange={(ev) => modStore.configureMod(m.id, { [p.key]: ev.target.value })} />
                    </Row>
                  ) : (
                    <SliderRow key={p.key} label={p.label} min={p.min ?? 0} max={p.max ?? 100} step={p.step ?? 1} value={Number(value)} format={(v) => `${v}${p.unit ?? ""}`} onChange={(v) => modStore.configureMod(m.id, { [p.key]: v })} />
                  );
                })
              : null}
          </React.Fragment>
        ))}
        <Row label="Créer un mod">
          <Button icon={Wand2} onClick={() => wmStore.openApp("mod-studio")}>
            Ouvrir l’atelier
          </Button>
        </Row>
      </Section>
      <Section title="Widgets">
        {mods.widgets.map((w) => (
          <ToggleRow key={w.id} label={w.title} checked={w.enabled} onChange={(enabled) => modStore.updateWidget(w.id, { enabled })} />
        ))}
      </Section>
      <Section title="Données en direct" intro="Relie des commandes Linux et des services web à l’affichage du bureau.">
        <ToggleRow
          label="Activer"
          hint={`${reactive.sources.filter((s) => s.enabled).length} sources et ${reactive.bindings.filter((b) => b.enabled).length} liaisons actives.`}
          checked={reactive.engineEnabled}
          onChange={(v) => reactiveEngine.setEngineEnabled(v)}
        />
        {reactive.surfaces.map((s) => (
          <ToggleRow key={s.id} label={s.name} checked={s.enabled} disabled={!reactive.engineEnabled} onChange={(enabled) => reactiveEngine.upsertSurface({ ...s, enabled })} />
        ))}
      </Section>
      <Section title="CSS personnel" intro="S’applique à tout le bureau, dès que vous quittez la case.">
        <textarea className="uk-field uk-mono" aria-label="CSS personnel" rows={5} spellCheck={false} value={css} onChange={(e) => setCss(e.target.value)} onBlur={() => css !== mods.userCss && modStore.setUserCss(css)} />
      </Section>
      <Section title="Partager ou repartir de zéro">
        <Row label="Toute l’apparence dans un fichier">
          <Button icon={Download} onClick={exportPack}>
            Exporter
          </Button>
          <Button icon={Upload} onClick={() => picker.current?.click()}>
            Importer
          </Button>
          <input
            ref={picker}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              void importPack(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </Row>
        <Row label="Apparence d’origine" stack>
          <ConfirmButton
            icon={RotateCcw}
            confirm="Rétablir"
            question="Remettre thème, mods, widgets et bureau 3D à leur état d’origine ?"
            onConfirm={() => {
              modStore.resetAll();
              setCss("");
              wmStore.pushToast("Apparence d’origine", "C’est fait.", "info");
            }}
          >
            Rétablir l’apparence d’origine
          </ConfirmButton>
        </Row>
      </Section>
    </>
  );
};

const Spatial: React.FC = () => {
  const d = useMods().desktop3d;
  const set = modStore.setDesktop3d.bind(modStore);
  return (
    <>
      <Section title="Bureau 3D" intro="Vos fenêtres posées dans un paysage en trois dimensions. Demande une bonne carte graphique.">
        <ToggleRow label="Activer" checked={d.enabled} onChange={(enabled) => set({ enabled })} />
        <SelectRow label="Paysage" value={d.scene} options={SCENES} onChange={(scene) => set({ scene })} />
        <SelectRow label="Disposition des fenêtres" value={d.layout} options={LAYOUTS} onChange={(layout) => set({ layout })} />
        <SelectRow
          label="Lumière et ciel"
          value={d.hdriPreset}
          options={[...HDRI_PRESETS.map((h) => ({ value: h.id, label: h.name })), ...(HDRI_PRESETS.some((h) => h.id === d.hdriPreset) ? [] : [{ value: d.hdriPreset, label: "Fichier personnel" }])]}
          onChange={(hdriPreset) => set({ hdriPreset })}
        />
        <TextRow label="Ciel personnel" hint="L’adresse d’un fichier .hdr." value={d.hdriUrl} placeholder="https://…/ciel.hdr" onSave={(hdriUrl) => set(hdriUrl ? { hdriPreset: "custom", hdriUrl } : { hdriUrl })} />
      </Section>
      <Section title="Affichage">
        <ToggleRow label="Dock et barre du haut dans la scène" checked={d.spatialChrome3d} onChange={(spatialChrome3d) => set({ spatialChrome3d })} />
        <ToggleRow label="Barre de commandes 3D" checked={d.showControlsHud} onChange={(showControlsHud) => set({ showControlsHud })} />
        <ToggleRow label="Ombres" checked={d.shadowsEnabled} onChange={(shadowsEnabled) => set({ shadowsEnabled })} />
        <ToggleRow label="Voir le dos des fenêtres" checked={d.doubleSidedWindows} onChange={(doubleSidedWindows) => set({ doubleSidedWindows })} />
        <ToggleRow label="Le ciel comme fond" checked={d.hdriBackground} onChange={(hdriBackground) => set({ hdriBackground })} />
        <SliderRow label="Éclat des lumières" min={0} max={2} step={0.1} value={d.bloomIntensity} format={percent} onChange={(bloomIntensity) => set({ bloomIntensity })} />
        <SliderRow label="Quantité de particules" min={0.25} max={2} step={0.05} value={d.particleDensity} format={percent} onChange={(particleDensity) => set({ particleDensity })} />
      </Section>
      <Section title="Se déplacer" intro="Touches ZQSD, souris, pavé tactile ou doigts.">
        <ToggleRow label="Tourner autour de la scène" checked={d.interactiveOrbit} onChange={(interactiveOrbit) => set({ interactiveOrbit })} />
        <SliderRow label="Vitesse de déplacement" min={0.3} max={3} step={0.1} value={d.moveSpeed} format={times} onChange={(moveSpeed) => set({ moveSpeed })} />
        <SliderRow label="Mouvement automatique" min={0} max={2} step={0.1} value={d.cameraSpeed} format={times} onChange={(cameraSpeed) => set({ cameraSpeed })} />
        <Row label="Caméra" stack>
          <div className="uk-actions">
            <Button onClick={() => spatial3dBridge.dispatchCamera({ kind: "overview" })}>Tout voir</Button>
            <Button onClick={() => spatial3dBridge.dispatchCamera({ kind: "reset" })}>Revenir au départ</Button>
            <Button onClick={() => spatial3dBridge.resetDepthOffsets()}>Réaligner les fenêtres</Button>
          </div>
        </Row>
      </Section>
    </>
  );
};

const PARTS: Readonly<Record<AppearancePart, React.FC>> = { theme: Theme, windows: Windows, effects: Effects, mods: Mods, "3d": Spatial };

export const AppearanceSection: React.FC<{ part: AppearancePart; onPart: (p: AppearancePart) => void }> = ({ part, onPart }) => {
  const Part = PARTS[part];
  return (
    <>
      <div className="set-sub">
        <Segmented label="Partie" value={part} options={APPEARANCE_PARTS} onChange={onPart} />
      </div>
      <Part key={part} />
    </>
  );
};
