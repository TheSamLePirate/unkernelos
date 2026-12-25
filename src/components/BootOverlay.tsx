import { Effect } from "effect";
import { RotateCcw } from "lucide-react";
import React, { useEffect, useState } from "react";
import { appRuntime, useVm, VmService } from "../core/runtime.ts";
import { HorizonLandscape } from "./horizon/HorizonLandscape.tsx";

/** The machine names its steps for developers; this says the same to anyone. */
function plainStage(stage: string): string {
  const size = /\(([^)]*Mo)\)/.exec(stage)?.[1];
  if (/^T[ée]l[ée]chargement/.test(stage)) return size ? `Téléchargement du système, ${size}` : "Téléchargement du système";
  if (/pr[êe]t$/.test(stage)) return "Votre bureau est prêt";
  if (/bureau/i.test(stage)) return "Ouverture du bureau";
  return "Démarrage de Linux";
}

const boot = (safe: boolean): void => {
  appRuntime.runFork(
    Effect.flatMap(VmService, (v) => v.boot(safe ? { safeMode: true, cpus: 1, worker: false } : undefined)).pipe(Effect.ignore),
  );
};

/**
 * The desktop's own landscape, with its sun rising as far as the machine has
 * really started. When Linux runs, this fades and the desktop is already there.
 */
export const BootOverlay: React.FC = () => {
  const phase = useVm((s) => s.phase);
  const progress = useVm((s) => s.bootProgress);
  const stage = useVm((s) => s.bootStage);
  const error = useVm((s) => s.error);
  const ready = phase === "running" || phase === "suspended";
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!ready) {
      setGone(false);
      return;
    }
    const t = setTimeout(() => setGone(true), 440);
    return () => clearTimeout(t);
  }, [ready]);

  // Linux is downloaded as it is read: without a connection it starts only from the pieces kept.
  const offline = phase === "error" && (!navigator.onLine || /failed to fetch|networkerror|load failed|fetch failed/i.test(error ?? ""));
  useEffect(() => {
    if (!offline) return;
    const retry = () => boot(false);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [offline]);

  if (gone) return null;
  const done = ready ? 100 : progress;

  return (
    <div className="hz-cover hz-boot" data-boot-overlay data-leaving={ready || undefined}>
      <HorizonLandscape rise={phase === "error" ? 0.15 : done / 100} />
      {phase === "error" ? (
        <div className="hz-boot-body hz-boot-error" role="alert">
          <h1>{offline ? "Pas de connexion" : "Linux n’a pas démarré"}</h1>
          <p>{offline ? "Linux n’est pas encore entier sur cet appareil : ce démarrage demande Internet. Vos fichiers sont gardés sur cet appareil ; le démarrage reprendra au retour du réseau." : "Vos fichiers ne sont pas touchés. Un nouvel essai suffit le plus souvent."}</p>
          <button type="button" autoFocus className="hz-btn hz-btn-primary" onClick={() => boot(false)}>
            <RotateCcw size={17} /> Réessayer
          </button>
          <details>
            <summary>Ça ne marche toujours pas ?</summary>
            <pre>{error}</pre>
            <button type="button" className="hz-btn" onClick={() => boot(true)}>
              Démarrer en mode simplifié
            </button>
          </details>
        </div>
      ) : (
        <div className="hz-boot-body">
          <h1>unkernelOS</h1>
          <p className="hz-boot-stage" role="status">{ready ? "Votre bureau est prêt" : plainStage(stage)}</p>
          <progress aria-label="Démarrage" max={100} value={done} />
        </div>
      )}
    </div>
  );
};
