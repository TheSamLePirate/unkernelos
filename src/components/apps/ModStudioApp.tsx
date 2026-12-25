/** "Personnalisation": whole desktops, extensions, widgets, animated wallpapers, live data. Single settings live in Réglages › Apparence. */
import { Box, Copy, Download, Droplets, Frame, MoreHorizontal, Palette, RotateCcw, Save, Trash2, Undo2, Upload, Wand2, type LucideIcon } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import {
  DEFAULT_CUSTOM_THEME,
  modStore,
  useMods,
  type CustomDesktopWidget,
  type CustomShaderMod,
  type OsVariant,
  type VariantFamily,
} from "../../core/mod-store.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm, askText } from "../horizon/ask.ts";
import { ReactiveModStudioPane } from "./ReactiveModStudioPane.tsx";
import { ToggleRow } from "./settings/kit.tsx";
import { updateConfig } from "./settings/use-config.ts";
import { MasterDetail, Slider } from "./shared/MasterDetail.tsx";
import { plainAbout, plainName } from "./shared/studio-names.ts";
import { CopyButton, IconButton, Note, Segmented, Tabs } from "./shared/tool.tsx";

type StudioTab = "desktops" | "extensions" | "widgets" | "wallpapers" | "live" | "commands";

const COMMANDS: readonly { readonly title: string; readonly cmd: string }[] = [
  { title: "Bureau 3D autour de la Terre, fenêtres en mur", cmd: `osctl call mod.desktop3d.set '{"enabled":true,"layout":"spatial-grid","scene":"earth-orbit","spatialChrome3d":true,"shadowsEnabled":true,"doubleSidedWindows":true}'` },
  { title: "Bureau 3D sur l’océan, fenêtres en arc", cmd: `osctl call mod.desktop3d.set '{"enabled":true,"layout":"curved-cockpit","scene":"ocean-sunset","hdriPreset":"venice-4k"}'` },
  { title: "Jupiter en fond d’écran", cmd: `osctl call mod.backdrop.set '{"id":"backdrop-jupiter-hubble"}'` },
  { title: "Ranger les fenêtres : une grande, le reste à côté", cmd: `osctl call wm.grid '{"mode":"master-stack"}'` },
  { title: "Tous les effets de fenêtres du bureau classique", cmd: `osctl call mod.fx.set '{"openAnimation":"flip3d","wobblyDrag":true,"burnClose":true,"genieMinimize":true,"hoverTilt3d":true,"chromaBorder":true}'` },
  { title: "Afficher le widget Météo", cmd: `osctl call mod.widget.upsert '{"id":"widget-weather-live","enabled":true}'` },
  { title: "Lire le nombre de processus de Linux avec Python", cmd: `osctl call mod.source.upsert '{"id":"src-py","kind":"python","enabled":true,"intervalMs":5000,"outputPrefix":"py","code":"import json,os;print(json.dumps({\\"procs\\":len([d for d in os.listdir(\\"/proc\\") if d.isdigit()])}))"}'` },
  { title: "Ajouter un texte en direct dans la barre du haut", cmd: `osctl call mod.surface.upsert '{"id":"surf-ai-pill","contentType":"html","slot":"topbar","enabled":true,"html":"<span style=\\"color:#38bdf8;font:10px monospace\\">{{sys.cpu}}% · {{agent.tokens}}t</span>"}'` },
];

const STARTER_WGSL = `fn renderCustom(uv: vec2<f32>, aspect: f32, t: f32, px: vec2<f32>) -> vec3<f32> {
  let p = (uv - 0.5) * vec2<f32>(aspect, 1.0);
  let r = length(p);
  let a = atan2(p.y, p.x);
  let wave = 0.5 + 0.5 * sin(r * 18.0 - t * 2.4 + sin(a * 5.0 + t));
  let c1 = vec3<f32>(0.08, 0.04, 0.22);
  let c2 = vec3<f32>(0.12, 0.78, 0.95);
  let c3 = vec3<f32>(0.92, 0.24, 0.58);
  return mix(c1, mix(c2, c3, 0.5 + 0.5 * sin(a * 3.0 - t)), pow(wave, 2.2) * 0.65);
}`;

const STARTER_WIDGET_HTML = `<!doctype html><html><head><style>
*{box-sizing:border-box;margin:0}
body{height:100vh;padding:14px;color:#edf1ef;font:14px/1.4 system-ui,sans-serif;display:grid;align-content:center;gap:4px}
b{font-size:26px;font-weight:600;font-variant-numeric:tabular-nums}
span{color:#b0bdc0}
</style></head><body>
<b id="t"></b>
<span>Processeur : <i id="cpu">…</i> %</span>
<script>
const tick=()=>{document.getElementById('t').textContent=new Date().toLocaleTimeString('fr')};
tick();setInterval(tick,1000);
addEventListener('message',e=>{if(e.data?.source==='unkernelos-widget-telemetry')document.getElementById('cpu').textContent=Math.round(e.data.cpu)});
</script></body></html>`;

const newId = (kind: string) => `${kind}-${Date.now().toString(36)}`;

/** The look before the last change made here, so that trying a desktop costs nothing. */
let before: string | null = null;
/** The last change was a file: undoing it takes away everything the file brought. */
let beforeImport = false;
const remember = () => {
  before = modStore.exportBundleJson();
  beforeImport = false;
};
/** Puts the look back, and keeps what was created or edited since. */
const undo = () => {
  if (!before) return;
  if (beforeImport) {
    modStore.importBundleJson(before, true);
    before = null;
    return;
  }
  const was = JSON.parse(before);
  before = null;
  const now = modStore.getSnapshot();
  const both = <T extends { readonly id: string }>(current: readonly T[], saved: readonly T[], keep: (now: T, was: T | undefined) => T) => [
    ...current.map((c) => keep(c, saved.find((s) => s.id === c.id))),
    ...saved.filter((s) => !current.some((c) => c.id === s.id)),
  ];
  delete was.reactive;
  modStore.importBundleJson(
    JSON.stringify({
      ...was,
      mods: both(now.mods, was.mods, (c, w) => ({ ...c, enabled: w?.enabled ?? false, paramValues: w?.paramValues })),
      widgets: both(now.widgets, was.widgets, (c, w) => ({ ...c, enabled: w?.enabled ?? false })),
      shaders: both(now.shaders, was.shaders, (c) => c),
      variants: both(now.variants.filter((v) => !v.builtin), was.variants, (c) => c),
    }),
  );
};

/* ── Whole desktops ─────────────────────────────────────────────────────── */

const BAR: Readonly<Record<string, string>> = { win95: "#c0c0c0", winxp: "#245edb", win11: "#1c2430", "kde-plasma": "#2a2e32", "xfce-lxde": "#2b3038" };

/** A small drawing of the desktop, from its own settings. */
const DesktopSketch: React.FC<{ v: OsVariant }> = ({ v }) => {
  const [a, b] = v.swatches;
  const horizon = v.desktopMode === "horizon";
  const bg = horizon
    ? "linear-gradient(#17303d, #2d5561 62%, #1c333b 63%)"
    : v.theme.fallbackBg !== DEFAULT_CUSTOM_THEME.fallbackBg
      ? v.theme.fallbackBg
      : `linear-gradient(150deg, color-mix(in srgb, ${a} 50%, #0b111a), color-mix(in srgb, ${b} 30%, #0b111a))`;
  const bar = BAR[v.shell.taskbarMode];
  const grey = v.shell.taskbarMode === "win95";
  return (
    <span className="ms-sketch" style={{ background: bg }} aria-hidden>
      {(horizon || v.shell.topBarStyle !== "hidden") && <i className="ms-top" />}
      {v.shell.taskbarMode === "ios-springboard" ? (
        <span className="ms-apps">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ background: v.swatches[i % 3] }} />)}</span>
      ) : (
        <span className="ms-win" style={{ borderRadius: Math.min(7, v.decorator.radiusPx / 3), background: grey ? "#c0c0c0" : `rgb(${v.theme.glassRgb} / 0.88)` }}>
          <i style={{ background: grey ? b : v.shell.taskbarMode === "winxp" ? a : undefined, flexDirection: v.decorator.buttonPosition === "left" ? "row" : "row-reverse" }}>
            <u style={{ background: v.shell.taskbarMode === "winxp" ? b : a }} /><u /><u />
          </i>
        </span>
      )}
      {bar ? (
        <span className="ms-bar" style={{ background: bar, justifyContent: v.shell.taskbarMode === "win11" ? "center" : undefined }}><i style={{ background: a }} /><i /><i /></span>
      ) : v.shell.taskbarMode === "visionos-ornament" ? (
        <span className="ms-rail"><i /><i /><i /></span>
      ) : (
        <span className="ms-dock"><i style={{ background: a }} /><i style={{ background: b }} /><i /><i /></span>
      )}
    </span>
  );
};

const FAMILIES: readonly { readonly value: "all" | VariantFamily; readonly label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "windows", label: "Windows" },
  { value: "linux", label: "Linux" },
  { value: "apple", label: "Apple" },
  { value: "creative", label: "Autres" },
];

const MORE: readonly { readonly tab: string; readonly icon: LucideIcon; readonly label: string; readonly about: string }[] = [
  { tab: "appearance", icon: Palette, label: "Couleurs et fond", about: "Teinte, clair ou sombre, image de fond, terminal" },
  { tab: "windows-dock", icon: Frame, label: "Fenêtres et barres", about: "Style, boutons, dock, barre du haut" },
  { tab: "eyecandy", icon: Droplets, label: "Effets et sons", about: "Animations, pointeur, particules, coins de l’écran" },
  { tab: "desktop3d", icon: Box, label: "Bureau 3D", about: "Paysage, lumière, disposition des fenêtres" },
];

const Desktops: React.FC = () => {
  const mods = useMods();
  const { horizonEnabled } = useWm();
  const [family, setFamily] = useState<"all" | VariantFamily>("all");
  const { shell, fx, desktop3d } = mods;
  const save = async () => {
    const name = await askText({ title: "Enregistrer ce bureau", text: "Ses couleurs, son fond, ses barres, ses extensions et ses widgets.", action: "Enregistrer", value: "Mon bureau" });
    if (!name) return;
    modStore.saveCurrentAsVariant(newId("custom"), name, "Enregistré par vous", "");
    setFamily("all");
    wmStore.pushToast("Bureau enregistré", name, "success");
  };
  const remove = async (v: OsVariant) => {
    if (await askConfirm({ title: `Supprimer « ${plainName(v.name)} » ?`, text: "Le bureau affiché ne change pas.", action: "Supprimer", danger: true })) modStore.removeVariant(v.id);
  };
  return (
    <div className="tl-scroll">
      <div className="tl-page">
        <section className="tl-section">
          <div className="tl-between">
            <p className="tl-muted">Un ensemble de réglages d’un coup. Vos fenêtres restent ouvertes.</p>
            <div className="max-w-full overflow-x-auto"><Segmented label="Famille" value={family} options={FAMILIES} onChange={setFamily} /></div>
          </div>
          <ul className="ms-grid">
            {mods.variants.filter((v) => family === "all" || v.family === family).map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className="ms-card"
                  aria-pressed={mods.activeVariantId === v.id && horizonEnabled === (v.desktopMode === "horizon")}
                  onClick={() => {
                    remember();
                    modStore.applyVariant(v.id);
                  }}
                >
                  <DesktopSketch v={v} />
                  <strong>{plainName(v.name)}</strong>
                  <span>{plainAbout(v.name, v.tagline)}</span>
                </button>
                {!v.builtin && <IconButton label={`Supprimer ${plainName(v.name)}`} icon={Trash2} onClick={() => void remove(v)} />}
              </li>
            ))}
          </ul>
          <div className="tl-actions">
            <button type="button" className="hz-btn" onClick={() => void save()}><Save size={15} aria-hidden />Enregistrer mon bureau actuel</button>
          </div>
        </section>

        <section className="tl-section">
          <h2>Régler un détail</h2>
          <ul className="tl-list tl-lines">
            {MORE.map(({ tab, icon: Icon, label, about }) => (
              <li key={tab}>
                <Icon size={17} className="tl-dim ml-1 shrink-0" aria-hidden />
                <button type="button" className="tl-item" onClick={() => wmStore.openApp("settings", { tab })}>
                  <strong>{label}</strong>
                  <span>{about}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="tl-section">
          <h2>Pour le bureau classique</h2>
          {horizonEnabled && <p className="tl-muted">En activer un ouvre le bureau classique.</p>}
          <div>
            <ToggleRow label="Changer d’espace en cube" checked={shell.compizCube} onChange={(compizCube) => modStore.setShell({ compizCube })} />
            <ToggleRow
              label="Fenêtres élastiques"
              hint="Elles se déforment quand on les déplace."
              checked={fx.wobblyDrag || shell.compizWobbly}
              onChange={(on) => {
                modStore.setFx({ wobblyDrag: on });
                modStore.setShell({ compizWobbly: on });
              }}
            />
          </div>
          <Slider label="Le paysage 3D suit la souris" min={0} max={2} step={0.1} value={desktop3d.mouseParallax} text={desktop3d.mouseParallax ? `× ${desktop3d.mouseParallax.toFixed(1).replace(".", ",")}` : "non"} onChange={(mouseParallax) => modStore.setDesktop3d({ mouseParallax })} />
        </section>
      </div>
    </div>
  );
};

/* ── Extensions (CSS) ───────────────────────────────────────────────────── */

const Extensions: React.FC = () => {
  const mods = useMods();
  const [id, setId] = useState("");
  return (
    <MasterDetail
      label="Extensions"
      items={mods.mods}
      id={id}
      onPick={setId}
      name={(m) => plainName(m.name)}
      about={(m) => plainAbout(m.name, m.description)}
      isOn={(m) => m.enabled}
      onToggle={(m, on) => modStore.toggleMod(m.id, on)}
      empty="Aucune extension"
      add={{
        label: "Nouvelle extension",
        run: () => {
          const made = newId("mod-css");
          modStore.upsertMod({ id: made, name: "Mon extension", author: "Vous", version: "1.0.0", kind: "css", scope: "specific", description: "Feuille de style personnelle", tags: ["custom", "css"], enabled: true, css: "/* Exemple : la bordure de la fenêtre active. */\n.glass-surface-focused {\n  border-color: rgb(217 195 154 / 0.7) !important;\n}" });
          return made;
        },
      }}
    >
      {(m, back) => (
        <>
          <div className="tl-bar">
            {back}
            <h2 className="tl-grow">{plainName(m.name)}</h2>
            {!m.builtin && (
              <IconButton label="Supprimer l’extension" icon={Trash2} onClick={() => void askConfirm({ title: `Supprimer « ${m.name} » ?`, action: "Supprimer", danger: true }).then((ok) => ok && modStore.uninstallMod(m.id))} />
            )}
          </div>
          <div className="tl-scroll">
            <div className="tl-page">
              <p className="tl-muted">{plainAbout(m.name, m.description)}</p>
              {(m.decoratorPatch || m.shellPatch) && <Note>Fonctionne sur le bureau classique : l’activer l’ouvre.</Note>}
              {!m.builtin && <ExtensionEditor key={m.id} id={m.id} name={m.name} css={m.css ?? ""} />}
              {m.params?.length ? (
                <div className="tl-form">
                  {!m.enabled && <p className="tl-small">Changer un réglage active l’extension.</p>}
                  {m.params.map((p) => {
                    const value = m.paramValues?.[p.key] ?? p.defaultValue;
                    const set = (v: number | string) => {
                      if (!m.enabled) modStore.toggleMod(m.id, true);
                      modStore.configureMod(m.id, { [p.key]: v });
                    };
                    return p.type === "color" ? (
                      <label key={p.key} className="tl-between"><span className="tl-muted">{plainName(p.label)}</span><input type="color" value={String(value)} onChange={(e) => set(e.target.value)} /></label>
                    ) : (
                      <Slider key={p.key} label={plainName(p.label)} min={p.min ?? 0} max={p.max ?? 100} step={p.step ?? 1} value={Number(value)} text={`${String(value).replace(".", ",")}${p.unit ? ` ${p.unit}` : ""}`} onChange={set} />
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </>
      )}
    </MasterDetail>
  );
};

const ExtensionEditor: React.FC<{ id: string; name: string; css: string }> = ({ id, name, css }) => {
  const [draft, setDraft] = useState({ name, css });
  const mod = modStore.getSnapshot().mods.find((m) => m.id === id);
  const save = () => mod && modStore.upsertMod({ ...mod, name: draft.name.trim() || "Mon extension", css: draft.css, enabled: true });
  return (
    <form className="tl-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <label className="tl-label">Nom<input className="tl-field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label className="tl-label">Style (CSS), pour tout le bureau
        <textarea className="tl-field tl-mono" rows={12} spellCheck={false} value={draft.css} onChange={(e) => setDraft({ ...draft, css: e.target.value })} />
      </label>
      <div className="tl-actions"><button type="submit" className="hz-btn hz-btn-primary" disabled={draft.name === name && draft.css === css}>Appliquer</button></div>
    </form>
  );
};

/* ── Widgets ────────────────────────────────────────────────────────────── */

const SIZES = [["x", "À gauche"], ["y", "En haut"], ["width", "Largeur"], ["height", "Hauteur"]] as const;

const Widgets: React.FC = () => {
  const mods = useMods();
  const [id, setId] = useState("");
  return (
    <MasterDetail
      label="Widgets"
      items={mods.widgets}
      id={id}
      onPick={setId}
      name={(w) => plainName(w.title)}
      about={(w) => plainAbout(w.title, w.description)}
      isOn={(w) => w.enabled}
      onToggle={(w, enabled) => modStore.updateWidget(w.id, { enabled })}
      empty="Aucun widget"
      before={
        <div className="px-3">
          <ToggleRow label="Horloge et notes" hint="À droite du bureau classique." checked={mods.shell.showStockWidgets} onChange={(showStockWidgets) => modStore.setShell({ showStockWidgets })} />
        </div>
      }
      add={{
        label: "Nouveau widget",
        run: () => {
          const made = newId("widget-custom");
          modStore.upsertWidget({ id: made, title: "Mon widget", emoji: "", description: "Créé par vous", x: 64, y: 84, width: 240, height: 140, enabled: true, transparent: false, html: STARTER_WIDGET_HTML });
          return made;
        },
      }}
    >
      {(w, back) => <WidgetEditor key={w.id} w={w} back={back} />}
    </MasterDetail>
  );
};

const WidgetEditor: React.FC<{ w: CustomDesktopWidget; back: React.ReactNode }> = ({ w, back }) => {
  const [title, setTitle] = useState(plainName(w.title));
  const [html, setHtml] = useState(w.html);
  const [shown, setShown] = useState(w.html);
  useEffect(() => {
    const t = setTimeout(() => setShown(html), 500);
    return () => clearTimeout(t);
  }, [html]);
  const changed = html !== w.html || title !== plainName(w.title);
  return (
    <>
      <div className="tl-bar">
        {back}
        <h2 className="tl-grow">{plainName(w.title)}</h2>
        {!w.builtin && (
          <IconButton label="Supprimer le widget" icon={Trash2} onClick={() => void askConfirm({ title: `Supprimer « ${w.title} » ?`, action: "Supprimer", danger: true }).then((ok) => ok && modStore.removeWidget(w.id))} />
        )}
        <button
          type="button"
          className="hz-btn hz-btn-primary"
          disabled={!changed && w.enabled}
          onClick={() => modStore.updateWidget(w.id, { title: title === plainName(w.title) ? w.title : title.trim() || "Widget", html, enabled: true })}
        >
          {changed ? "Enregistrer" : "Afficher"}
        </button>
      </div>
      <div className="tl-scroll">
        <div className="tl-page">
          <div className="ms-preview">
            <iframe srcDoc={shown} title={`Aperçu : ${plainName(w.title)}`} sandbox="allow-scripts allow-forms" style={{ width: w.width, height: w.height }} />
          </div>
          <p className="tl-small">Sur le bureau, faites-le glisser pour le placer et tirez son coin pour l’agrandir.</p>
          <div className="tl-form">
            <label className="tl-label">Nom<input className="tl-field" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <div className="grid grid-cols-4 gap-2 @max-[460px]/tl:grid-cols-2">
              {SIZES.map(([key, label]) => (
                <label key={key} className="tl-label" title="En pixels">{label}<input type="number" className="tl-field" value={w[key]} onChange={(e) => modStore.updateWidget(w.id, { [key]: Number(e.target.value) || 0 })} /></label>
              ))}
            </div>
            <details>
              <summary>Modifier le code (HTML)</summary>
              <div className="tl-form pt-3">
                <textarea className="tl-field tl-mono" rows={16} spellCheck={false} aria-label="Code HTML du widget" value={html} onChange={(e) => setHtml(e.target.value)} />
                <p className="tl-small">Le widget reçoit en direct <code>cpu</code>, <code>gpu</code>, <code>mem</code>, <code>cpus</code> et <code>ports</code> par <code>addEventListener(&quot;message&quot;, …)</code>.</p>
              </div>
            </details>
          </div>
        </div>
      </div>
    </>
  );
};

/* ── Animated wallpapers (WGSL) ─────────────────────────────────────────── */

const putShader = (id: string | null) => {
  remember();
  if (modStore.getSnapshot().desktop3d.enabled) modStore.setDesktop3d({ enabled: false });
  if (id) updateConfig({ webgpuWallpaper: true });
  modStore.setActiveShaderMod(id);
};

const Wallpapers: React.FC = () => {
  const mods = useMods();
  const [id, setId] = useState(mods.activeShaderModId ?? "");
  return (
    <MasterDetail
      label="Fonds animés"
      items={mods.shaders}
      id={id}
      onPick={setId}
      name={(s) => plainName(s.name)}
      about={(s) => (mods.activeShaderModId === s.id && mods.wallpaperMode === "system" ? <span className="tl-ok">Votre fond actuel</span> : plainAbout(s.name, s.description))}
      empty="Aucun fond animé"
      add={{
        label: "Nouveau fond",
        run: () => {
          const made = newId("shader-custom");
          modStore.upsertShader({ id: made, name: "Mon fond", author: "Vous", description: "Créé par vous", previewGradient: "linear-gradient(135deg,#17303d,#2d5561)", wgsl: STARTER_WGSL });
          return made;
        },
      }}
    >
      {(s, back) => <ShaderEditor key={s.id} s={s} back={back} />}
    </MasterDetail>
  );
};

const ShaderEditor: React.FC<{ s: CustomShaderMod; back: React.ReactNode }> = ({ s, back }) => {
  const mods = useMods();
  const { horizonEnabled } = useWm();
  const [name, setName] = useState(plainName(s.name));
  const [wgsl, setWgsl] = useState(s.wgsl);
  const active = mods.activeShaderModId === s.id && mods.wallpaperMode === "system";
  const changed = wgsl !== s.wgsl || name !== plainName(s.name);
  const apply = () => {
    if (changed) modStore.upsertShader({ ...s, name: name === plainName(s.name) ? s.name : name.trim() || "Mon fond", wgsl });
    putShader(s.id);
  };
  return (
    <>
      <div className="tl-bar">
        {back}
        <h2 className="tl-grow">{plainName(s.name)}</h2>
        {!s.builtin && (
          <IconButton label="Supprimer le fond" icon={Trash2} onClick={() => void askConfirm({ title: `Supprimer « ${s.name} » ?`, action: "Supprimer", danger: true }).then((ok) => ok && modStore.deleteShader(s.id))} />
        )}
        <button type="button" className="hz-btn hz-btn-primary" disabled={active && !changed} onClick={apply}>{active && !changed ? "Actif" : "Appliquer"}</button>
      </div>
      <div className="tl-scroll">
        <div className="tl-page">
          <span className="ms-shader" style={{ background: s.previewGradient }} aria-hidden />
          <p className="tl-muted">{plainAbout(s.name, s.description).replace(/([^.!?])$/, "$1.")} L’animation se voit sur le bureau.</p>
          {active && mods.shaderCompileError && (
            <Note tone="bad">Ce code ne fonctionne pas, le fond n’a pas changé.<details><summary>Détail</summary><code className="whitespace-pre-wrap">{mods.shaderCompileError}</code></details></Note>
          )}
          {active && (
            <div className="tl-actions">
              <button type="button" className="hz-btn" onClick={() => (horizonEnabled ? modStore.setWallpaperMode("horizon") : putShader(null))}>
                {horizonEnabled ? "Revenir au paysage Horizon" : "Revenir au fond du thème"}
              </button>
            </div>
          )}
          <details open={!s.builtin}>
            <summary>Modifier le code (WGSL)</summary>
            <div className="tl-form pt-3">
              <label className="tl-label">Nom<input className="tl-field" value={name} onChange={(e) => setName(e.target.value)} /></label>
              <textarea className="tl-field tl-mono" rows={18} spellCheck={false} aria-label="Code WGSL du fond" value={wgsl} onChange={(e) => setWgsl(e.target.value)} />
              <p className="tl-small">La fonction <code>renderCustom(uv, aspect, t, px)</code> donne la couleur de chaque point. <code>hash21(vec2)</code> est disponible, et <code>u.cpu</code>, <code>u.ram</code>, <code>u.mouseX</code>, <code>u.daylight</code> suivent les données en direct.</p>
            </div>
          </details>
        </div>
      </div>
    </>
  );
};

/* ── For agents and scripts ─────────────────────────────────────────────── */

const Commands: React.FC = () => (
  <div className="tl-scroll">
    <div className="tl-page">
      <p className="tl-muted">Tout ce qui est ici se change aussi depuis le terminal, ou par un agent. La liste complète est dans l’app API pour agents.</p>
      <ul className="tl-list tl-lines">
        {COMMANDS.map((c) => (
          <li key={c.title}>
            <div className="tl-grow grid gap-1 py-3">
              <strong className="font-medium">{c.title}</strong>
              <code className="tl-muted select-text">{c.cmd}</code>
            </div>
            <CopyButton text={c.cmd} title={`Copier : ${c.title}`} />
          </li>
        ))}
      </ul>
    </div>
  </div>
);

/* ── The app ────────────────────────────────────────────────────────────── */

const imported = (text: string) => {
  const was = modStore.exportBundleJson();
  const res = modStore.importBundleJson(text);
  if (res.ok) {
    before = was;
    beforeImport = true;
    wmStore.pushToast("Apparence importée", res.off ? `${res.off} élément${res.off > 1 ? "s" : ""} en direct, resté${res.off > 1 ? "s" : ""} éteint${res.off > 1 ? "s" : ""} : ce sont des programmes. Lisez-les avant de les allumer.` : "", res.off ? "warn" : "success");
  } else wmStore.pushToast("Import refusé", "Ce n’est pas un fichier d’apparence d’unkernelOS.", "error");
};

const exportFile = () => {
  const url = URL.createObjectURL(new Blob([modStore.exportBundleJson()], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `unkernelos-apparence-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
};

export const ModStudioApp: React.FC = () => {
  const mods = useMods();
  const [tab, setTab] = useState<StudioTab>("desktops");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const count = (list: readonly { readonly enabled: boolean }[]) => list.filter((x) => x.enabled).length;

  const reset = async () => {
    if (!(await askConfirm({ title: "Revenir à l’apparence d’origine ?", text: "Vos extensions, widgets, fonds et bureaux enregistrés sont effacés. Vos fichiers et vos fenêtres ne changent pas.", action: "Tout remettre", danger: true }))) return;
    remember();
    modStore.resetAll();
  };

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <Tabs
          className="tl-grow"
          label="Personnalisation"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "desktops", label: "Bureaux" },
            { id: "extensions", label: "Extensions", count: count(mods.mods) },
            { id: "widgets", label: "Widgets", count: count(mods.widgets) },
            { id: "wallpapers", label: "Fonds animés" },
            { id: "live", label: "Données en direct" },
            { id: "commands", label: "Commandes" },
          ]}
        />
        {before && (
          <IconButton
            label="Revenir à l’apparence d’avant"
            icon={Undo2}
            onClick={undo}
          />
        )}
        <IconButton label="Autres actions" icon={MoreHorizontal} onClick={(e) => setMenu(below(e))} />
        <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => { void e.target.files?.[0]?.text().then(imported); e.target.value = ""; }} />
      </div>
      {tab === "desktops" ? <Desktops /> : tab === "extensions" ? <Extensions /> : tab === "widgets" ? <Widgets /> : tab === "wallpapers" ? <Wallpapers /> : tab === "live" ? <ReactiveModStudioPane /> : <Commands />}
      {menu && (
        <ActionMenu
          label="Toute l’apparence"
          at={menu}
          close={() => setMenu(null)}
          actions={[
            { label: "Enregistrer dans un fichier", icon: Download, run: exportFile },
            { label: "Copier en texte", icon: Copy, run: () => void navigator.clipboard.writeText(modStore.exportBundleJson()).then(() => wmStore.pushToast("Apparence copiée", "", "success"), () => wmStore.pushToast("Copie refusée", "Le navigateur n’a pas donné accès au presse-papiers.", "error")) },
            { label: "Ouvrir un fichier", icon: Upload, run: () => picker.current?.click() },
            { label: "Coller un texte", icon: Wand2, run: () => void askText({ title: "Coller une apparence", text: "Le texte copié depuis un autre unkernelOS.", action: "Importer", value: "" }).then((t) => t && imported(t)) },
            { label: "Apparence d’origine", icon: RotateCcw, danger: true, run: () => void reset() },
          ]}
        />
      )}
    </div>
  );
};
