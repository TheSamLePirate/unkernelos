import React from "react";
import {
  effectiveCpus,
  PERF_PROFILES,
  perfPatch,
  readDeviceTraits,
  recommendProfile,
  type ConcretePerfProfileId,
  type PerfProfileId,
} from "../../../core/perf-profiles.ts";
import { useVm } from "../../../core/runtime.ts";
import { formatMiB, Note, Section, SelectRow, SliderRow, ToggleRow } from "./kit.tsx";
import { updateConfig, useConfig } from "./use-config.ts";

const nameOf = (id: PerfProfileId) => PERF_PROFILES.find((p) => p.id === id)?.name ?? "Personnalisé";
const SWAP = [
  { value: "zram", label: "Comprimée en mémoire (conseillé)" },
  { value: "zswap", label: "Comprimée, puis sur le disque" },
  { value: "off", label: "Aucune" },
] as const;

export const PerformanceSection: React.FC = () => {
  const cfg = useConfig();
  const traits = readDeviceTraits();
  const isolated = useVm((s) => s.crossOriginIsolated);
  const running = useVm((s) => s.phase === "running");
  const cpus = useVm((s) => s.cpus);
  const memory = useVm((s) => s.memoryMiB);
  const recommended = recommendProfile(traits);
  const what = (id: PerfProfileId) => {
    const p = id === "auto" || id === "custom" ? perfPatch(recommended, traits) : perfPatch(id as ConcretePerfProfileId, traits);
    const n = effectiveCpus({ cpus: p.cpus, worker: cfg.worker }, traits.cores, isolated);
    return `${formatMiB(p.memoryMiB)} · ${n} processeur${n > 1 ? "s" : ""}`;
  };
  return (
    <>
      <Section title="Profil" intro="Un seul choix règle la machine Linux et les effets du bureau pour cet appareil.">
        <div className="set-choices" role="radiogroup" aria-label="Profil de performances">
          {PERF_PROFILES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={cfg.perfProfile === p.id}
              className="set-choice"
              onClick={() => updateConfig({ perfProfile: p.id })}
            >
              <span className="set-choice-name">
                {p.name}
                {p.id === "auto" ? <small>ici : {nameOf(recommended)}</small> : null}
              </span>
              <span className="uk-muted uk-small">{p.tagline}</span>
              <span className="uk-dim uk-small uk-num">{what(p.id)}</span>
            </button>
          ))}
        </div>
        {cfg.perfProfile === "custom" ? (
          <p className="uk-muted" style={{ marginTop: 10 }}>
            Réglage personnalisé : vous avez changé une valeur ci-dessous. Choisir un profil la remplace.
          </p>
        ) : null}
        <p className="uk-dim uk-small" style={{ marginTop: 10 }}>
          Cet appareil : {traits.cores} cœurs{traits.memoryGiB ? `, ${traits.memoryGiB} Go de mémoire ou plus` : ""}.
          {running ? ` La machine tourne avec ${formatMiB(memory)} et ${cpus} processeur${cpus > 1 ? "s" : ""}.` : ""}
        </p>
        {!isolated ? (
          <div style={{ marginTop: 10 }}>
            <Note tone="warn">Cette page n’a pas l’isolation qu’il faut pour plusieurs processeurs : la machine n’en a qu’un.</Note>
          </div>
        ) : null}
      </Section>

      <Section title="Machine" intro="Pour régler à la main. Ces valeurs comptent au prochain démarrage.">
        <SliderRow
          label="Mémoire"
          hint="2 Go suffisent pour développer ; 3 Go pour un navigateur ou une grosse compilation."
          min={256}
          max={3072}
          step={128}
          value={cfg.memoryMiB}
          format={formatMiB}
          onChange={(memoryMiB) => updateConfig({ memoryMiB })}
        />
        <SliderRow
          label="Processeurs"
          hint={`Gardez-en au moins un pour le navigateur : cet appareil en a ${traits.cores}.`}
          min={1}
          max={Math.min(16, traits.cores)}
          value={Math.min(cfg.cpus, traits.cores)}
          onChange={(n) => updateConfig({ cpus: n })}
        />
        <SelectRow label="Mémoire de secours" hint="Évite qu’un programme soit tué quand la mémoire manque." value={cfg.swap} options={SWAP} onChange={(swap) => updateConfig({ swap })} />
        <SelectRow
          label="Pause automatique"
          hint="Met la machine en pause quand vous ne l’utilisez plus et que rien n’y travaille. Elle reprend à votre retour."
          value={cfg.autosuspendSec}
          options={[
            { value: 0, label: "Jamais" },
            { value: 120, label: "Après 2 minutes" },
            { value: 300, label: "Après 5 minutes" },
            { value: 900, label: "Après 15 minutes" },
            { value: 1800, label: "Après 30 minutes" },
            ...([0, 120, 300, 900, 1800].includes(cfg.autosuspendSec) ? [] : [{ value: cfg.autosuspendSec, label: `Après ${cfg.autosuspendSec} s` }]),
          ]}
          onChange={(autosuspendSec) => updateConfig({ autosuspendSec })}
        />
      </Section>

      <Section title="Bureau" intro="Prend effet tout de suite.">
        <SliderRow label="Flou des fenêtres" hint="Le flou coûte à la carte graphique. 0 l’éteint." min={0} max={48} value={cfg.glassBlur} format={(v) => (v ? `${v} px` : "aucun")} onChange={(glassBlur) => updateConfig({ glassBlur })} />
        <ToggleRow label="Fond animé" checked={cfg.webgpuWallpaper} onChange={(webgpuWallpaper) => updateConfig({ webgpuWallpaper })} />
        <ToggleRow label="Widgets du bureau" checked={cfg.desktopWidgets} onChange={(desktopWidgets) => updateConfig({ desktopWidgets })} />
        <ToggleRow label="Agrandir les icônes du dock au survol" checked={cfg.dockMagnification} onChange={(dockMagnification) => updateConfig({ dockMagnification })} />
        <ToggleRow
          label="Terminal dessiné par la carte graphique"
          hint="Plus fluide. À éteindre si le texte s’affiche mal."
          checked={cfg.webgpuTerminal}
          onChange={(webgpuTerminal) => updateConfig({ webgpuTerminal })}
        />
      </Section>
    </>
  );
};
