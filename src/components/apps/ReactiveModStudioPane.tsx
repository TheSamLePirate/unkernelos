/** "Données en direct": values from Linux, the web and agents that drive colours, wallpapers and small displays. */
import { MoreHorizontal, Play, RotateCcw, Trash2, Zap } from "lucide-react";
import React, { useState } from "react";
import { modStore } from "../../core/mod-store.ts";
import {
  reactiveEngine,
  useReactiveMod,
  type BindingTarget,
  type DataSourceKind,
  type ReactiveModState,
  type SurfaceContentType,
  type SurfaceSlot,
} from "../../core/reactive-mod-engine.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm } from "../horizon/ask.ts";
import { Switch, ToggleRow } from "./settings/kit.tsx";
import { updateConfig } from "./settings/use-config.ts";
import { MasterDetail } from "./shared/MasterDetail.tsx";
import { plainAbout, plainName } from "./shared/studio-names.ts";
import { IconButton, Note, Segmented } from "./shared/tool.tsx";

type Part = "sets" | "values" | "sources" | "links" | "scripts" | "displays";

const TARGETS: readonly { readonly id: BindingTarget; readonly label: string; readonly range?: string }[] = [
  { id: "theme.accentPrimary", label: "Couleur principale", range: "une couleur, #rrggbb" },
  { id: "theme.accentSecondary", label: "Couleur secondaire", range: "une couleur, #rrggbb" },
  { id: "theme.blurPx", label: "Flou des fenêtres", range: "en pixels" },
  { id: "theme.glassOpacity", label: "Opacité des fenêtres", range: "de 0,45 à 0,95" },
  { id: "eyecandy.nightShiftWarmth", label: "Lumière chaude", range: "de 0 à 100" },
  { id: "eyecandy.ambientParticles", label: "Particules", range: "rain, snow, sakura, fireflies ou none" },
  { id: "eyecandy.ambientParticleDensity", label: "Densité des particules", range: "de 0,3 à 2" },
  { id: "eyecandy.vignetteStrength", label: "Bords assombris", range: "de 0 à 80" },
  { id: "eyecandy.motionSpeed", label: "Vitesse des animations", range: "de 0,3 à 2" },
  { id: "decorator.activeGlowPx", label: "Halo de la fenêtre active", range: "de 0 à 64" },
  { id: "shell.dockMagStrength", label: "Agrandissement du dock", range: "de 0 à 1" },
  { id: "shell.dockIconScale", label: "Taille des icônes du dock", range: "de 0,8 à 1,25" },
  { id: "desktop3d.bloomIntensity", label: "Bureau 3D : éclat", range: "de 0 à 2" },
  { id: "desktop3d.cameraSpeed", label: "Bureau 3D : vitesse", range: "de 0 à 2" },
  { id: "desktop3d.particleDensity", label: "Bureau 3D : particules", range: "de 0,25 à 2" },
  { id: "shader.custom0", label: "Fond animé : u.custom0" },
  { id: "shader.custom1", label: "Fond animé : u.custom1" },
  { id: "shader.custom2", label: "Fond animé : u.custom2" },
  { id: "shader.custom3", label: "Fond animé : u.custom3" },
  { id: "cssVar", label: "Variable CSS" },
];
const targetName = (id: BindingTarget) => TARGETS.find((t) => t.id === id)?.label ?? id;

const SLOTS: readonly { readonly id: SurfaceSlot; readonly label: string }[] = [
  { id: "wallpaper", label: "Derrière tout" },
  { id: "desktop", label: "Sur le bureau" },
  { id: "overlay", label: "Par-dessus les fenêtres" },
  { id: "topbar", label: "Barre du haut" },
  { id: "dock", label: "Dock" },
  { id: "titlebar", label: "Titre de la fenêtre active" },
  { id: "3d-panel", label: "Bureau 3D" },
];
const KINDS: Readonly<Record<DataSourceKind, string>> = {
  shell: "Commande Linux",
  python: "Python",
  bun: "Bun",
  node: "Node.js",
  http: "Adresse web (JSON)",
  js: "JavaScript, dans le navigateur",
};
const CANVAS = `const w = canvas.clientWidth, h = canvas.clientHeight;
const cpu = sig("sys.cpu", 20) / 100;
ctx.clearRect(0, 0, w, h);
ctx.fillStyle = "rgb(217 195 154 / 0.3)";
ctx.beginPath();
ctx.arc(w / 2, h / 2, 40 + cpu * 60 + Math.sin(t * 2) * 6, 0, Math.PI * 2);
ctx.fill();`;
const HTML = `<div style="padding:10px 14px;border-radius:12px;background:rgb(16 28 35 / 0.9);color:#edf1ef;font:13px system-ui">Processeur {{sys.cpu}} % · {{weather.temp}} °C</div>`;

const newId = (kind: string) => `${kind}-${Date.now().toString(36)}`;
const seconds = (ms: number) => `toutes les ${String(ms / 1000).replace(".", ",")} s`;
const confirmDelete = (name: string, run: () => void) =>
  void askConfirm({ title: `Supprimer « ${plainName(name)} » ?`, action: "Supprimer", danger: true }).then((ok) => ok && run());

/* ── Ready-made sets ────────────────────────────────────────────────────── */

interface LiveSet {
  readonly name: string;
  readonly about: string;
  readonly source?: string;
  readonly script?: string;
  readonly shader?: string;
  readonly surfaces?: readonly string[];
}
const SETS: readonly LiveSet[] = [
  { name: "Au fil du jour", about: "Le ciel, les couleurs et la lumière suivent l’heure et la météo.", source: "src-weather-live", script: "script-circadian-weather", shader: "shader-circadian-sky" },
  { name: "Au rythme de Linux", about: "Le fond, le halo et le dock suivent le processeur, la mémoire et les agents.", script: "script-telemetry-reactor", shader: "shader-telemetry-reactor" },
  { name: "Tout afficher", about: "De petits compteurs dans la barre du haut, le dock, les titres, sur le bureau et en 3D.", source: "src-weather-live", surfaces: ["surf-topbar-weather-pulse", "surf-dock-meter", "surf-hud-telemetry", "surf-titlebar-badge", "surf-3d-holo-board"] },
];
const setIsOn = (r: ReactiveModState, s: LiveSet) =>
  r.engineEnabled &&
  (!s.source || !!r.sources.find((x) => x.id === s.source)?.enabled) &&
  (!s.script || !!r.scripts.find((x) => x.id === s.script)?.enabled) &&
  (s.surfaces ?? []).every((id) => r.surfaces.find((x) => x.id === id)?.enabled);
const switchSet = (r: ReactiveModState, s: LiveSet, on: boolean) => {
  if (on) reactiveEngine.setEngineEnabled(true);
  const source = r.sources.find((x) => x.id === s.source);
  if (source) reactiveEngine.upsertSource({ ...source, enabled: on });
  const script = r.scripts.find((x) => x.id === s.script);
  if (script) reactiveEngine.upsertScript({ ...script, enabled: on });
  for (const id of s.surfaces ?? []) {
    const surface = r.surfaces.find((x) => x.id === id);
    if (surface) reactiveEngine.upsertSurface({ ...surface, enabled: on });
  }
  if (!s.shader) return;
  if (on) {
    updateConfig({ webgpuWallpaper: true });
    modStore.setActiveShaderMod(s.shader);
  }
  else if (modStore.getSnapshot().activeShaderModId === s.shader) {
    modStore.setActiveShaderMod(null);
    if (wmStore.getSnapshot().horizonEnabled) modStore.setWallpaperMode("horizon");
  }
};

/* ── Parts ──────────────────────────────────────────────────────────────── */

/** The engine derives these from the machine's activity; it does not measure them. Real counters come from the source "Compteurs de Linux". */
const ESTIMATED = new Set(["sys.cpu", "sys.gpu"]);

const Values: React.FC<{ r: ReactiveModState }> = ({ r }) => {
  const [find, setFind] = useState("");
  const [key, setKey] = useState("custom.energy");
  const [value, setValue] = useState("0.85");
  const all = Object.values(r.signals).sort((a, b) => a.key.localeCompare(b.key));
  const seen = all.filter((s) => `${s.key} ${s.label ?? ""}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <div className="tl-scroll">
      <div className="tl-page">
        <p className="tl-muted">Ces valeurs sont lisibles partout : dans une expression avec <code>sig(&quot;sys.cpu&quot;)</code>, dans un affichage avec <code>{"{{sys.cpu}}"}</code>, en CSS avec <code>var(--sig-sys-cpu)</code>.</p>
        {all.length > 8 && <input type="search" className="tl-field" placeholder="Chercher une valeur" aria-label="Chercher une valeur" value={find} onChange={(e) => setFind(e.target.value)} />}
        {seen.length ? (
          <table className="tl-table">
            <thead><tr><th scope="col">Nom</th><th scope="col">Valeur</th></tr></thead>
            <tbody>
              {seen.map((s) => (
                <tr key={s.key}><td title={s.label}><code>{s.key}</code>{ESTIMATED.has(s.key) && <span className="tl-dim"> · estimation</span>}</td><td className="wrap-anywhere">{String(s.value)}{s.unit ? ` ${s.unit}` : ""}</td></tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="tl-dim">{all.length ? "Rien à ce nom." : "Aucune valeur pour l’instant."}</p>
        )}
        <details>
          <summary>Envoyer une valeur d’essai</summary>
          <form
            className="tl-actions pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(value);
              reactiveEngine.pushSignal(key.trim() || "custom.val", value.trim() !== "" && Number.isFinite(n) ? n : value);
            }}
          >
            <input className="tl-field tl-mono" data-auto aria-label="Nom" value={key} onChange={(e) => setKey(e.target.value)} />
            <input className="tl-field tl-mono" data-auto aria-label="Valeur" value={value} onChange={(e) => setValue(e.target.value)} />
            <button type="submit" className="hz-btn">Envoyer</button>
            <button type="button" className="hz-btn" title="Ajoute 4 200 à agent.tokens" onClick={() => reactiveEngine.recordAgentActivity(4200, 1)}><Zap size={15} aria-hidden />Simuler un agent au travail</button>
          </form>
        </details>
      </div>
    </div>
  );
};

const DetailBar: React.FC<{ back: React.ReactNode; title: string; remove?: () => void; run?: () => void }> = ({ back, title, remove, run }) => (
  <div className="tl-bar">
    {back}
    <h2 className="tl-grow">{title}</h2>
    {remove && <IconButton label="Supprimer" icon={Trash2} onClick={remove} />}
    {run && <button type="button" className="hz-btn hz-btn-primary" onClick={run}><Play size={15} aria-hidden />Essayer</button>}
  </div>
);
const Failed: React.FC<{ error?: string | null }> = ({ error }) =>
  error ? <Note tone="bad">Le dernier essai a échoué.<details><summary>Détail</summary><code className="whitespace-pre-wrap">{error}</code></details></Note> : null;
const Name: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => (
  <label className="tl-label">Nom<input className="tl-field" value={plainName(value)} onChange={(e) => onChange(e.target.value)} /></label>
);
const Every: React.FC<{ ms: number; min: number; onChange: (ms: number) => void }> = ({ ms, min, onChange }) => (
  <label className="tl-label">Intervalle, en secondes
    <input type="number" className="tl-field" min={min / 1000} step={min / 1000} value={ms / 1000} onChange={(e) => onChange(Math.max(min, Math.round(Number(e.target.value) * 1000) || 5000))} />
  </label>
);

const Sources: React.FC<{ r: ReactiveModState }> = ({ r }) => {
  const [id, setId] = useState("");
  const put = reactiveEngine.upsertSource.bind(reactiveEngine);
  return (
    <MasterDetail
      label="Sources"
      items={r.sources}
      id={id}
      onPick={setId}
      name={(s) => plainName(s.name)}
      about={(s) => (s.enabled && s.lastError ? <span className="tl-bad">En échec</span> : plainAbout(s.name, s.description))}
      isOn={(s) => s.enabled}
      onToggle={(s, enabled) => put({ ...s, enabled })}
      empty="Aucune source"
      add={{
        label: "Nouvelle source",
        run: () => put({ id: newId("src-custom"), name: "Ma source", emoji: "", description: "Créée par vous", kind: "shell", enabled: false, intervalMs: 5000, outputPrefix: "custom", code: `echo '{"value": 42, "status": "ok"}'` }).id,
      }}
    >
      {(s, back) => (
        <>
          <DetailBar back={back} title={plainName(s.name)} run={() => void reactiveEngine.runSource(s.id)} remove={s.builtin ? undefined : () => confirmDelete(s.name, () => reactiveEngine.removeSource(s.id))} />
          <div className="tl-scroll">
            <div className="tl-page">
              <p className="tl-muted">{plainAbout(s.name, s.description)}</p>
              <Failed error={s.lastError} />
              {!s.lastError && s.lastOutput && <div className="tl-section"><h3>Dernier résultat{s.lastDurationMs !== undefined && <span className="tl-small"> · {s.lastDurationMs} ms</span>}</h3><pre className="tl-out">{s.lastOutput}</pre></div>}
              <div className="tl-form">
                {!s.builtin && <Name value={s.name} onChange={(name) => put({ ...s, name })} />}
                <div className="tl-form-2">
                  <label className="tl-label">Lue avec
                    <select className="tl-field" value={s.kind} onChange={(e) => put({ ...s, kind: e.target.value as DataSourceKind })}>
                      {Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                    </select>
                  </label>
                  <label className="tl-label" title={`Donne par exemple ${s.outputPrefix || "sys"}.value`}>Début du nom des valeurs<input className="tl-field tl-mono" value={s.outputPrefix} onChange={(e) => put({ ...s, outputPrefix: e.target.value })} /></label>
                  <Every ms={s.intervalMs} min={500} onChange={(intervalMs) => put({ ...s, intervalMs })} />
                </div>
                <label className="tl-label">{s.kind === "http" ? "Adresse" : "Code : il affiche un nombre, un texte ou un objet JSON"}
                  <textarea className="tl-field tl-mono" rows={s.kind === "http" ? 3 : 9} spellCheck={false} value={s.code} onChange={(e) => put({ ...s, code: e.target.value })} />
                </label>
                <details open={s.kind === "http" && !!s.parser}>
                  <summary>Choisir quoi garder du résultat</summary>
                  <label className="tl-label pt-3"><span>Expression JavaScript, qui reçoit <code>raw</code>, <code>json</code> et <code>signals</code></span>
                    <textarea className="tl-field tl-mono" rows={5} spellCheck={false} placeholder="Vide si le résultat est déjà un objet JSON" value={s.parser ?? ""} onChange={(e) => put({ ...s, parser: e.target.value })} />
                  </label>
                </details>
              </div>
            </div>
          </div>
        </>
      )}
    </MasterDetail>
  );
};

const Links: React.FC<{ r: ReactiveModState }> = ({ r }) => {
  const [id, setId] = useState("");
  const put = reactiveEngine.upsertBinding.bind(reactiveEngine);
  return (
    <MasterDetail
      label="Liaisons"
      items={r.bindings}
      id={id}
      onPick={setId}
      name={(b) => plainName(b.name)}
      about={(b) => (b.enabled && b.lastError ? <span className="tl-bad">En échec</span> : targetName(b.target))}
      isOn={(b) => b.enabled}
      onToggle={(b, enabled) => put({ ...b, enabled })}
      empty="Aucune liaison"
      add={{
        label: "Nouvelle liaison",
        run: () => put({ id: newId("bind"), name: "Ma liaison", description: "Créée par vous", enabled: false, target: "theme.accentPrimary", expression: `lerpColor("#d9c39a", "#d2674f", clamp(sig("sys.cpu") / 100, 0, 1))` }).id,
      }}
    >
      {(b, back) => {
        const range = TARGETS.find((t) => t.id === b.target)?.range;
        return (
          <>
            <DetailBar back={back} title={plainName(b.name)} remove={b.builtin ? undefined : () => confirmDelete(b.name, () => reactiveEngine.removeBinding(b.id))} />
            <div className="tl-scroll">
              <div className="tl-page">
                <p className="tl-muted">{plainAbout(b.name, b.description)}</p>
                <Failed error={b.enabled ? b.lastError : null} />
                <div className="tl-form">
                  {!b.builtin && <Name value={b.name} onChange={(name) => put({ ...b, name })} />}
                  <div className="tl-form-2">
                    <label className="tl-label">Ce qui change
                      <select className="tl-field" disabled={b.builtin} value={b.target} onChange={(e) => put({ ...b, target: e.target.value as BindingTarget, cssVarName: e.target.value === "cssVar" ? b.cssVarName ?? "--ma-variable" : undefined })}>
                        {TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                    </label>
                    {b.target === "cssVar" && <label className="tl-label">Nom de la variable<input className="tl-field tl-mono" value={b.cssVarName ?? ""} onChange={(e) => put({ ...b, cssVarName: e.target.value })} /></label>}
                  </div>
                  <label className="tl-label">Expression{range ? `, qui donne ${range}` : ""}
                    <textarea className="tl-field tl-mono" rows={4} spellCheck={false} value={b.expression} onChange={(e) => put({ ...b, expression: e.target.value })} />
                  </label>
                  {b.enabled && b.lastValue !== undefined && (
                    <p className="tl-row">Résultat : {b.lastValue.startsWith("#") && <span className="size-4 rounded" style={{ background: b.lastValue }} aria-hidden />}<code>{b.lastValue}</code></p>
                  )}
                  <details>
                    <summary>Fonctions disponibles</summary>
                    <ul className="tl-muted grid gap-1.5 pt-3">
                      <li><code>sig(&quot;sys.cpu&quot;, 0)</code> : une valeur, ou 0 si elle manque</li>
                      <li><code>clamp(v, min, max)</code> : garde entre deux bornes</li>
                      <li><code>mapRange(v, 0, 100, 8, 40)</code> : passe d’une échelle à une autre</li>
                      <li><code>smoothstep(a, b, v)</code> : monte en douceur de 0 à 1</li>
                      <li><code>lerpColor(&quot;#d9c39a&quot;, &quot;#d2674f&quot;, t)</code> : entre deux couleurs</li>
                      <li><code>hsl(teinte, saturation, clarté)</code> : une couleur</li>
                    </ul>
                  </details>
                </div>
              </div>
            </div>
          </>
        );
      }}
    </MasterDetail>
  );
};

const Scripts: React.FC<{ r: ReactiveModState }> = ({ r }) => {
  const [id, setId] = useState("");
  const [ran, setRan] = useState("");
  const put = reactiveEngine.upsertScript.bind(reactiveEngine);
  return (
    <MasterDetail
      label="Scripts"
      items={r.scripts}
      id={id}
      onPick={(next) => { setId(next); setRan(""); }}
      name={(s) => plainName(s.name)}
      about={(s) => (s.enabled && s.lastError ? <span className="tl-bad">En échec</span> : plainAbout(s.name, s.description))}
      isOn={(s) => s.enabled}
      onToggle={(s, enabled) => put({ ...s, enabled })}
      empty="Aucun script"
      add={{
        label: "Nouveau script",
        run: () => put({ id: newId("script"), name: "Mon script", emoji: "", description: "Créé par vous", enabled: false, intervalMs: 2000, code: `const cpu = sig("sys.cpu", 10);\nos.reactiveEngine.pushSignal("custom.status", cpu > 60 ? "occupé" : "calme");` }).id,
      }}
    >
      {(s, back) => (
        <>
          <DetailBar
            back={back}
            title={plainName(s.name)}
            run={() => setRan(reactiveEngine.runScript(s.id).ok ? s.id : "")}
            remove={s.builtin ? undefined : () => confirmDelete(s.name, () => reactiveEngine.removeScript(s.id))}
          />
          <div className="tl-scroll">
            <div className="tl-page">
              <p className="tl-muted">{plainAbout(s.name, s.description)}</p>
              <Failed error={s.lastError} />
              {ran === s.id && !s.lastError && <Note tone="ok">Le script s’est exécuté sans erreur.</Note>}
              <div className="tl-form">
                <div className="tl-form-2">
                  {!s.builtin && <Name value={s.name} onChange={(name) => put({ ...s, name })} />}
                  <Every ms={s.intervalMs} min={250} onChange={(intervalMs) => put({ ...s, intervalMs })} />
                </div>
                <label className="tl-label">Code JavaScript, exécuté {seconds(s.intervalMs)}
                  <textarea className="tl-field tl-mono" rows={16} spellCheck={false} value={s.code} onChange={(e) => put({ ...s, code: e.target.value })} />
                </label>
                <p className="tl-small">Le script a accès à toute la page et à Linux. À sa disposition : <code>sig(nom)</code>, <code>signals</code>, <code>state</code>, <code>fetch</code>, <code>document</code>, <code>os.execShell(commande)</code>, <code>os.call(méthode, paramètres)</code>, <code>os.modStore</code>, <code>os.wmStore</code>.</p>
              </div>
            </div>
          </div>
        </>
      )}
    </MasterDetail>
  );
};

const PLACE = [["x", "À gauche", 20], ["y", "En haut", 60], ["width", "Largeur", 280], ["height", "Hauteur", 160]] as const;
const POSE = { x: -1050, y: 160, z: 150, rx: 0, ry: 0.35, rz: 0 };

const Displays: React.FC<{ r: ReactiveModState }> = ({ r }) => {
  const [id, setId] = useState("");
  const put = reactiveEngine.upsertSurface.bind(reactiveEngine);
  return (
    <MasterDetail
      label="Affichages"
      items={r.surfaces}
      id={id}
      onPick={setId}
      name={(s) => plainName(s.name)}
      about={(s) => SLOTS.find((x) => x.id === s.slot)?.label}
      isOn={(s) => s.enabled}
      onToggle={(s, enabled) => put({ ...s, enabled })}
      empty="Aucun affichage"
      add={{
        label: "Nouvel affichage",
        run: () => put({ id: newId("surf"), name: "Mon affichage", emoji: "", description: "Créé par vous", enabled: true, contentType: "html", slot: "overlay", x: 24, y: 64, width: 280, height: 140, pointerEvents: "none", html: HTML }).id,
      }}
    >
      {(s, back) => (
        <>
          <DetailBar back={back} title={plainName(s.name)} remove={s.builtin ? undefined : () => confirmDelete(s.name, () => reactiveEngine.removeSurface(s.id))} />
          <div className="tl-scroll">
            <div className="tl-page">
              <p className="tl-muted">{plainAbout(s.name, s.description)}</p>
              {s.slot === "3d-panel" && <Note>Visible seulement dans le bureau 3D.</Note>}
              <div className="tl-form">
                {!s.builtin && <Name value={s.name} onChange={(name) => put({ ...s, name })} />}
                <div className="tl-form-2">
                  <label className="tl-label">Où
                    <select className="tl-field" value={s.slot} onChange={(e) => put({ ...s, slot: e.target.value as SurfaceSlot })}>
                      {SLOTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                    </select>
                  </label>
                  <label className="tl-label">Contenu
                    <select className="tl-field" value={s.contentType} onChange={(e) => put({ ...s, contentType: e.target.value as SurfaceContentType, canvasScript: s.canvasScript ?? (e.target.value === "canvas" ? CANVAS : undefined) })}>
                      <option value="html">HTML</option>
                      <option value="iframe">Page web</option>
                      <option value="canvas">Dessin animé par un script</option>
                    </select>
                  </label>
                </div>
                <ToggleRow label="Réagit à la souris" hint="Sinon les clics passent au travers." checked={(s.pointerEvents ?? "auto") === "auto"} onChange={(on) => put({ ...s, pointerEvents: on ? "auto" : "none" })} />
                {["desktop", "overlay", "dock", "3d-panel"].includes(s.slot) && (
                  <div className="grid grid-cols-4 gap-2 @max-[460px]/tl:grid-cols-2">
                    {PLACE.map(([key, label, fallback]) => (
                      <label key={key} className="tl-label" title="En pixels">{label}<input type="number" className="tl-field" value={s[key] ?? fallback} onChange={(e) => put({ ...s, [key]: Number(e.target.value) || 0 })} /></label>
                    ))}
                  </div>
                )}
                {s.slot === "3d-panel" && (
                  <div className="grid grid-cols-6 gap-2 @max-[620px]/tl:grid-cols-3">
                    {(["x", "y", "z", "rx", "ry", "rz"] as const).map((axis) => (
                      <label key={axis} className="tl-label">{axis.length === 1 ? `Position ${axis}` : `Rotation ${axis[1]}`}
                        <input type="number" className="tl-field" step={axis.length === 1 ? 25 : 0.05} value={s.pose3d?.[axis] ?? 0} onChange={(e) => put({ ...s, pose3d: { ...POSE, ...s.pose3d, [axis]: Number(e.target.value) || 0 } })} />
                      </label>
                    ))}
                  </div>
                )}
                {s.contentType === "iframe" && (
                  <label className="tl-label">Adresse de la page<input type="url" className="tl-field" placeholder="https://… ou vide pour le code ci-dessous" value={s.iframeUrl ?? ""} onChange={(e) => put({ ...s, iframeUrl: e.target.value })} /></label>
                )}
                {s.contentType === "canvas" ? (
                  <label className="tl-label"><span>Script, rappelé à chaque image avec <code>ctx</code>, <code>canvas</code>, <code>t</code>, <code>sig(nom)</code> et <code>os</code></span>
                    <textarea className="tl-field tl-mono" rows={14} spellCheck={false} value={s.canvasScript ?? ""} onChange={(e) => put({ ...s, canvasScript: e.target.value })} />
                  </label>
                ) : (
                  <label className="tl-label"><span>Code HTML. <code>{"{{sys.cpu}}"}</code> ou <code>{"{{weather.temp}}"}</code> affiche une valeur.</span>
                    <textarea className="tl-field tl-mono" rows={10} spellCheck={false} value={s.html ?? ""} onChange={(e) => put({ ...s, html: e.target.value })} />
                  </label>
                )}
                {s.contentType === "html" && (
                  <details open={!!s.script}>
                    <summary>Ajouter un script</summary>
                    <label className="tl-label pt-3"><span>Reçoit <code>root</code>, <code>signals</code>, <code>os</code>, <code>helpers</code> et <code>sig</code></span>
                      <textarea className="tl-field tl-mono" rows={4} spellCheck={false} placeholder={"root.style.opacity = 0.5 + sig('sys.cpu') / 200"} value={s.script ?? ""} onChange={(e) => put({ ...s, script: e.target.value })} />
                    </label>
                  </details>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </MasterDetail>
  );
};

/* ── The pane ───────────────────────────────────────────────────────────── */

export const ReactiveModStudioPane: React.FC = () => {
  const r = useReactiveMod();
  const [part, setPart] = useState<Part>("sets");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const parts: readonly { readonly value: Part; readonly label: string }[] = [
    { value: "sets", label: "Tout prêts" },
    { value: "values", label: "Valeurs" },
    { value: "sources", label: "Sources" },
    { value: "links", label: "Liaisons" },
    { value: "scripts", label: "Scripts" },
    { value: "displays", label: "Affichages" },
  ];
  const reset = async () => {
    if (await askConfirm({ title: "Remettre les données en direct à l’origine ?", text: "Vos sources, liaisons, scripts et affichages sont effacés.", action: "Tout remettre", danger: true })) reactiveEngine.resetAll();
  };
  return (
    <>
      <div className="tl-bar">
        <div className="tl-wide tl-grow overflow-x-auto"><Segmented label="Partie" value={part} options={parts} onChange={setPart} /></div>
        <div className="tl-narrow tl-grow">
          <select className="tl-field" aria-label="Partie" value={part} onChange={(e) => setPart(e.target.value as Part)}>
            {parts.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
        <span className="tl-row pl-2"><span className="tl-muted" aria-hidden>{r.engineEnabled ? "Activées" : "En pause"}</span><Switch label="Données en direct" checked={r.engineEnabled} onChange={(on) => reactiveEngine.setEngineEnabled(on)} /></span>
        <IconButton label="Autres actions sur les données" icon={MoreHorizontal} onClick={(e) => setMenu(below(e))} />
      </div>
      {part === "sets" ? (
        <div className="tl-scroll">
          <div className="tl-page">
            <p className="tl-muted">Une commande Linux, un service web ou un agent donne une valeur, et le bureau y réagit : ses couleurs, son fond, de petits compteurs.</p>
            <div>
              {SETS.map((s) => <ToggleRow key={s.name} label={s.name} hint={s.about} checked={setIsOn(r, s)} onChange={(on) => switchSet(r, s, on)} />)}
            </div>
            <p className="tl-small">Pour aller plus loin, créez une source, puis une liaison ou un affichage qui s’en sert. Les agents peuvent le faire pour vous avec <code>osctl call mod.source.upsert</code>, <code>mod.binding.upsert</code>, <code>mod.script.upsert</code> et <code>mod.surface.upsert</code>.</p>
          </div>
        </div>
      ) : part === "values" ? <Values r={r} /> : part === "sources" ? <Sources r={r} /> : part === "links" ? <Links r={r} /> : part === "scripts" ? <Scripts r={r} /> : <Displays r={r} />}
      {menu && <ActionMenu label="Données en direct" at={menu} close={() => setMenu(null)} actions={[{ label: "Tout remettre à l’origine", icon: RotateCcw, danger: true, run: () => void reset() }]} />}
    </>
  );
};
