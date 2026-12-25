import { CircleAlert, ExternalLink, LoaderCircle, Monitor, RotateCw, Smartphone, Wrench } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { pieceMissed } from "../../../core/offline-image.ts";
import { forgeStore, type Project, type Session } from "../../../core/forge/forge-store.ts";
import { PREVIEW_ORIGIN } from "../../../core/site.ts";
import { readPicked, type Picked } from "./picker.ts";

export interface PageError {
  readonly message: string;
  readonly where: string;
  readonly count: number;
}

export const Preview: React.FC<{
  project: Project;
  session: Session;
  picking: boolean;
  onPicked: (p: Picked | null) => void;
  onFix: (problem: string) => void;
  canFix: boolean;
}> = ({ project, session, picking, onPicked, onFix, canFix }) => {
  const { preview } = session;
  const [phone, setPhone] = useState(false);
  const [errors, setErrors] = useState<readonly PageError[]>([]);
  const [shown, setShown] = useState(false);
  const [loads, setLoads] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  const picked = useRef(onPicked);
  picked.current = onPicked;
  const asked = useRef(picking);
  asked.current = picking;
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== PREVIEW_ORIGIN) return;
      if (e.data?.t === "kw-picked" && asked.current) picked.current(readPicked(e.data));
      // The page starts over, also when the dev server reloads it: its past errors are gone.
      if (e.data?.t === "kw-preview-start") setErrors([]);
      if (e.data?.t !== "kw-preview-error") return;
      const message = String(e.data.message);
      const where = String(e.data.where);
      setErrors((all) => {
        const known = all.findIndex((x) => x.message === message);
        return known >= 0 ? all.with(known, { ...all[known]!, count: all[known]!.count + 1 }) : [...all, { message, where, count: 1 }].slice(-8);
      });
    };
    addEventListener("message", listen);
    return () => removeEventListener("message", listen);
  }, []);
  useEffect(() => setErrors([]), [preview.revision, preview.url]);

  useEffect(() => {
    const page = frame.current?.contentWindow;
    if (!picking || !page) return;
    page.postMessage({ t: "kw-pick", on: true }, PREVIEW_ORIGIN);
    return () => page.postMessage({ t: "kw-pick", on: false }, PREVIEW_ORIGIN);
  }, [picking, loads]);

  const failed = preview.status === "failed";
  const offline = failed && pieceMissed();
  return (
    <section className="fg-view" aria-label="Aperçu">
      <div className="fg-view-bar">
        <button className="hz-icon-btn" onClick={() => forgeStore.reloadPreview(project.slug)} aria-label="Recharger l'aperçu" title="Recharger"><RotateCw size={15} /></button>
        <span className="fg-address">{preview.status === "ready" ? `localhost:${preview.port}` : "Aperçu"}</span>
        <span className="fg-switch" role="group" aria-label="Taille de l'écran">
          <button aria-pressed={!phone} onClick={() => setPhone(false)} aria-label="Ordinateur" title="Ordinateur"><Monitor size={15} /></button>
          <button aria-pressed={phone} onClick={() => setPhone(true)} aria-label="Téléphone" title="Téléphone"><Smartphone size={15} /></button>
        </span>
        <a className="hz-icon-btn" aria-disabled={preview.status !== "ready"} href={preview.url || undefined} target="_blank" rel="noopener" aria-label="Ouvrir dans un onglet" title="Ouvrir dans un onglet"><ExternalLink size={15} /></a>
      </div>
      <div className="fg-stage" data-phone={phone || undefined} data-picking={picking || undefined}>
        {preview.url && !failed && (
          <iframe
            key={`${preview.url}#${preview.revision}`}
            ref={frame}
            src={preview.url}
            title={`Aperçu de ${project.title}`}
            onLoad={() => setLoads((n) => n + 1)}
            allow="autoplay; fullscreen; gamepad; clipboard-write; camera; microphone; geolocation"
          />
        )}
        {project.foreign && (
          <div className="fg-cover">
            <p>Ce projet n'est pas dans votre compte GitHub. Une fois lancé, son code tourne à part : il ne voit ni vos clés, ni vos autres projets, mais il peut utiliser Internet. L'agent, lui, suit les consignes que le projet contient, avec votre compte IA.</p>
            <div><button className="hz-btn hz-btn-primary" onClick={() => void forgeStore.trust(project.slug)}>Lancer l'app</button></div>
          </div>
        )}
        {preview.status === "starting" && (
          <div className="fg-cover"><LoaderCircle className="fg-spin" size={22} /><p>Démarrage de l'app</p></div>
        )}
        {failed && (
          <div className="fg-cover">
            <CircleAlert size={22} />
            <p>{offline ? "Il manque une partie de Linux pour lancer l'app sans connexion. Reconnectez-vous, puis réessayez." : "L'app ne démarre pas."}</p>
            {preview.log && !offline && <pre>{preview.log.trim().slice(-900)}</pre>}
            <div>
              {canFix && !offline && <button className="hz-btn hz-btn-primary" onClick={() => onFix(preview.log.trim().slice(-2500))}><Wrench size={15} />Demander à l'agent de réparer</button>}
              <button className="hz-btn" onClick={() => void forgeStore.startPreview(project.slug, true)}>Réessayer</button>
            </div>
          </div>
        )}
        {picking && <p className="fg-hint">Touchez l'élément à changer. Échap pour annuler.</p>}
      </div>
      {errors.length > 0 && !failed && (
        <div className="fg-errors">
          <button className="fg-errors-line" onClick={() => setShown(!shown)} aria-expanded={shown}>
            <CircleAlert size={15} />{errors.length === 1 ? "Une erreur dans l'app" : `${errors.length} erreurs dans l'app`}
          </button>
          {canFix && !offline && <button className="hz-btn" onClick={() => onFix(errors.map((e) => `${e.message}\n  ${e.where}`).join("\n\n"))}><Wrench size={14} />Réparer</button>}
          {shown && <pre>{errors.map((e) => `${e.message}${e.count > 1 ? ` (${e.count} fois)` : ""}`).join("\n\n")}</pre>}
        </div>
      )}
    </section>
  );
};
