import { Effect } from "effect";
import { AppWindow, Download, EyeOff, Lock, Moon, Mountain, Play, RotateCcw, Settings2, SunMedium, Turtle, Volume2, VolumeX, X, type LucideIcon } from "lucide-react";
import React, { useRef } from "react";
import { contextStore, useContexts } from "../core/context-store.ts";
import { modStore, useMods } from "../core/mod-store.ts";
import { OS_THEMES, WALLPAPER_SHADERS } from "../core/os-themes.ts";
import { pwaStore, usePwa } from "../core/pwa-service.ts";
import { appRuntime, SettingsService, useSubscriptionRef, useVm, VmService } from "../core/runtime.ts";
import { DEFAULT_UNKERNEL_CONFIG, type OsThemeId, type UnkernelConfig, type WallpaperShaderId } from "../core/schema.ts";
import { useWm, wmStore } from "../wm/wm-store.ts";
import { setHorizonPref, useHorizonPrefs } from "./horizon/prefs.ts";
import { usePanelFocus } from "./horizon/use-panel-focus.ts";

const close = (): void => wmStore.setControlCenter(false);
const patchCfg = (patch: Partial<UnkernelConfig>): void => {
  appRuntime.runFork(Effect.flatMap(SettingsService, (s) => s.updateConfig(patch)));
};
const vmDo = (f: "suspend" | "resume" | "reboot"): void => {
  close();
  appRuntime.runFork(Effect.flatMap(VmService, (v) => v[f]()).pipe(Effect.ignore));
};

const Toggle: React.FC<{ icon: LucideIcon; label: string; hint?: string; on: boolean; set: (on: boolean) => void }> = ({ icon: Icon, label, hint, on, set }) => (
  <button type="button" className="hz-toggle" aria-pressed={on} title={hint} onClick={() => set(!on)}>
    <Icon size={18} />
    {label}
  </button>
);

const Range: React.FC<{ label: string; value: number; min: number; max: number; unit: string; set: (n: number) => void }> = ({ label, value, unit, set, ...r }) => (
  <label className="hz-range">
    <span>{label}</span>
    <output>{value} {unit}</output>
    <input type="range" aria-label={label} step={1} value={value} onChange={(e) => set(Number(e.target.value))} {...r} />
  </label>
);

const Panel: React.FC = () => {
  const wm = useWm();
  const mods = useMods();
  const pwa = usePwa();
  const prefs = useHorizonPrefs();
  const contexts = useContexts();
  const cfg = useSubscriptionRef(Effect.map(SettingsService, (s) => s.configRef), DEFAULT_UNKERNEL_CONFIG);
  const phase = useVm((s) => s.phase);
  const cpus = useVm((s) => s.cpus);
  const memory = useVm((s) => s.memoryMiB);
  const distro = useVm((s) => s.distro);
  const panel = useRef<HTMLElement>(null);
  usePanelFocus(true, panel, close);
  const horizon = wm.horizonEnabled;
  const landscape = horizon && mods.wallpaperMode === "horizon";

  return (
    <>
      <div className="hz-scrim" style={{ background: "none" }} onClick={close} />
      <aside ref={panel} className="hz-surface hz-side" role="dialog" aria-label="Réglages rapides">
        <div className="hz-surface-head">
          <h2>Réglages rapides</h2>
          <button type="button" className="hz-icon-btn" style={{ marginLeft: "auto" }} aria-label="Masquer l’écran" title="Masquer l’écran (⌘⇧L)" onClick={() => { close(); wmStore.setLocked(true); }}>
            <Lock size={18} />
          </button>
          <button type="button" className="hz-icon-btn" aria-label="Tous les réglages" title="Tous les réglages" onClick={() => { close(); wmStore.openApp("settings"); }}>
            <Settings2 size={18} />
          </button>
          <button type="button" className="hz-icon-btn" aria-label="Fermer" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="hz-side-scroll">
          <div className="hz-toggles">
            {horizon && <Toggle icon={SunMedium} label="Mode clair" on={prefs.light} set={(light) => setHorizonPref({ light })} />}
            <Toggle icon={cfg.uiSounds ? Volume2 : VolumeX} label="Sons" on={cfg.uiSounds} set={(uiSounds) => patchCfg({ uiSounds })} />
            {horizon && <Toggle icon={Turtle} label="Moins d’animations" on={prefs.reduced} set={(reduced) => setHorizonPref({ reduced })} />}
            <Toggle icon={EyeOff} label="Mode privé" hint="Les copies et fichiers des tiroirs ne sont pas enregistrés" on={contexts.privateMode} set={(v) => contextStore.setPrivate(v)} />
          </div>

          <h3>Fond d’écran</h3>
          <div className="hz-swatches">
            {horizon && (
              <button type="button" aria-pressed={landscape} aria-label="Paysage Horizon" title="Paysage Horizon" onClick={() => modStore.setWallpaperMode("horizon")}>
                <i style={{ background: "linear-gradient(#2d5561 45%, #ead7ac 46%, #21383f 60%)" }} />
              </button>
            )}
            {(Object.keys(WALLPAPER_SHADERS) as WallpaperShaderId[]).map((id) => {
              const theme = Object.values(OS_THEMES).find((t) => t.defaultShader === id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={!landscape && cfg.wallpaperShader === id && !mods.activeShaderModId && !mods.activeBackdropImageId}
                  aria-label={WALLPAPER_SHADERS[id].name}
                  title={WALLPAPER_SHADERS[id].name}
                  onClick={() => {
                    modStore.setBackdropImage(null);
                    modStore.setActiveShaderMod(null);
                    patchCfg({ wallpaperShader: id, webgpuWallpaper: true });
                  }}
                >
                  <i style={{ background: `linear-gradient(135deg, ${theme?.swatches[0] ?? "#345"}, ${theme?.swatches[1] ?? "#9ab"})` }} />
                </button>
              );
            })}
          </div>

          {!horizon && (
            <>
              <h3>Thème</h3>
              <div className="hz-swatches">
                {(Object.keys(OS_THEMES) as OsThemeId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={cfg.osTheme === id}
                    aria-label={OS_THEMES[id].name}
                    title={OS_THEMES[id].name}
                    onClick={() => {
                      modStore.setTheme({ enabled: false });
                      modStore.setBackdropImage(null);
                      modStore.setActiveShaderMod(null);
                      patchCfg({ osTheme: id, wallpaperShader: OS_THEMES[id].defaultShader });
                    }}
                  >
                    <i style={{ background: `linear-gradient(135deg, ${OS_THEMES[id].swatches[0]}, ${OS_THEMES[id].swatches[1]})` }} />
                  </button>
                ))}
              </div>
            </>
          )}
          <Range label="Lumière chaude le soir" unit="%" min={0} max={100} value={mods.eyeCandy.nightShiftWarmth} set={(nightShiftWarmth) => modStore.setEyeCandy({ nightShiftWarmth })} />
          <Range label="Opacité des panneaux" unit="%" min={45} max={95} value={Math.round(cfg.glassOpacity * 100)} set={(n) => patchCfg({ glassOpacity: n / 100 })} />

          <h3>Bureau</h3>
          <div className="hz-toggles">
            {horizon && <Toggle icon={Mountain} label="Fenêtres à plat" hint="Sans fenêtres réduites sur les côtés" on={wm.horizonFlat} set={(v) => wmStore.setHorizonFlat(v)} />}
            <Toggle icon={AppWindow} label="Bureau classique" hint="Fenêtres libres et barre d’applications" on={!horizon} set={(v) => { close(); wmStore.setHorizonEnabled(!v); }} />
          </div>

          <h3>Machine Linux</h3>
          <p className="hz-machine-info">
            {distro.charAt(0).toUpperCase() + distro.slice(1)}, {cpus} processeur{cpus > 1 ? "s" : ""}, {(memory / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Go de mémoire
          </p>
          <div className="hz-machine">
            {phase === "suspended" ? (
              <button type="button" className="hz-btn hz-btn-primary" onClick={() => vmDo("resume")}><Play size={16} /> Reprendre</button>
            ) : (
              <button type="button" className="hz-btn" title="Tout reprend au même point" onClick={() => vmDo("suspend")}><Moon size={16} /> Mettre en veille</button>
            )}
            <button type="button" className="hz-btn" title="Ferme les programmes en cours" onClick={() => vmDo("reboot")}><RotateCcw size={16} /> Redémarrer</button>
          </div>
          {pwa.installable && !pwa.installed && (
            <button type="button" className="hz-btn" style={{ width: "100%", marginTop: 8 }} onClick={() => void pwaStore.promptInstall()}>
              <Download size={16} /> Installer sur cet appareil
            </button>
          )}
        </div>
      </aside>
    </>
  );
};

export const ControlCenter: React.FC = () => (useWm().controlCenterOpen ? <Panel /> : null);
