import { ArrowUpRight, Check, CircleAlert, Copy, Github, LoaderCircle, Share2 } from "lucide-react";
import React, { useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { forgeStore, type Project, type Session } from "../../../core/forge/forge-store.ts";
import { repoSlug, type PublishStep } from "../../../core/forge/publish.ts";
import { ConnectGithub } from "./Connect.tsx";
import { copyText } from "./keys.ts";
import { Sheet } from "./Sheet.tsx";

const STEPS: readonly (readonly [PublishStep, string])[] = [
  ["check", "Vérification du projet"],
  ["build", "Construction de l'app"],
  ["repo", "Dépôt GitHub"],
  ["code", "Envoi du code"],
  ["site", "Envoi du site"],
  ["online", "Mise en ligne"],
];

const QrCode: React.FC<{ text: string }> = ({ text }) => {
  const { data, size } = useMemo(() => encode(text, { border: 2 }), [text]);
  const path = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return <svg className="fg-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Code QR vers votre app" shapeRendering="crispEdges"><rect width={size} height={size} fill="#fff" /><path d={path} fill="#0d1c24" /></svg>;
};

export const Publish: React.FC<{ project: Project; session: Session; login: string; onClose: () => void; onFix: (problem: string) => void; canFix: boolean }> = ({
  project, session, login, onClose, onFix, canFix,
}) => {
  const { publish } = session;
  const [name, setName] = useState(project.repo ?? project.slug);
  const [isPrivate, setPrivate] = useState(project.isPrivate ?? false);
  const [copied, setCopied] = useState(false);
  const slug = repoSlug(name);
  const codeOnly = !project.web || isPrivate;
  const running = publish.status === "running";

  // What was agreed to holds for the next tries of this window.
  const agreed = useRef<{ allowSecrets?: boolean; replaceSite?: boolean }>({});
  const go = (extra: { allowSecrets?: boolean; replaceSite?: boolean } = {}) => {
    agreed.current = { ...agreed.current, ...extra };
    void forgeStore.publish(project.slug, { repoName: slug, isPrivate, codeOnly, ...agreed.current });
  };
  const at = STEPS.findIndex(([s]) => s === publish.step);
  const steps = codeOnly ? STEPS.filter(([s]) => s === "check" || s === "repo" || s === "code") : STEPS;
  const site = publish.result?.siteUrl;

  const title =
    publish.status === "done" ? (site ? "Votre app est en ligne" : "Le code est sur GitHub") : project.siteUrl ? "Mettre à jour" : "Publier";

  return (
    <Sheet title={title} onClose={onClose}>
        {!login ? (
          <ConnectGithub onDone={() => {}} />
        ) : publish.status === "done" ? (
          <div className="fg-live">
            {site ? (
              <>
                <a className="fg-url" href={site} target="_blank" rel="noreferrer">{site.replace(/^https:\/\//, "").replace(/\/$/, "")}<ArrowUpRight size={18} /></a>
                {!publish.result!.live && <p>GitHub finit de la préparer : elle répondra d'ici une ou deux minutes.</p>}
                <div className="fg-live-row">
                  <QrCode text={site} />
                  <div>
                    <p>Scannez pour l'ouvrir sur votre téléphone.</p>
                    <button className="hz-btn" onClick={() => void copyText(site).then(setCopied)}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copié" : "Copier le lien"}</button>
                    {"share" in navigator && <button className="hz-btn" onClick={() => void navigator.share({ title: project.title, url: site }).catch(() => {})}><Share2 size={15} />Partager</button>}
                  </div>
                </div>
              </>
            ) : (
              <p>Cette app a besoin d'un serveur pour tourner : elle reste dans votre machine, et son code est en sécurité sur GitHub.</p>
            )}
            <a className="hz-btn" href={publish.result!.repoUrl} target="_blank" rel="noreferrer"><Github size={15} />Voir le code</a>
          </div>
        ) : running ? (
          <ol className="fg-steps" aria-live="polite">
            {steps.map(([id, label]) => {
              const i = STEPS.findIndex(([s]) => s === id);
              const state = i < at ? "done" : i === at ? "now" : "next";
              return (
                <li key={id} data-state={state}>
                  {state === "done" ? <Check size={16} /> : state === "now" ? <LoaderCircle className="fg-spin" size={16} /> : <span />}
                  {label}{state === "now" && publish.detail && <small>{publish.detail}</small>}
                </li>
              );
            })}
          </ol>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); go(); }}>
            {publish.status === "failed" && (
              <div className="fg-problem" role="alert">
                <p><CircleAlert size={15} />{publish.error}</p>
                {publish.detail && (publish.reason === "build" || publish.reason === "other" || publish.reason === "pages" ? <details><summary>Détail</summary><pre>{publish.detail}</pre></details> : <pre>{publish.detail}</pre>)}
                {publish.reason === "build" && canFix && <button type="button" className="hz-btn" onClick={() => { onFix(publish.detail); onClose(); }}>Demander à l'agent de réparer</button>}
                {publish.reason === "site-exists" && <button type="button" className="hz-btn" onClick={() => go({ replaceSite: true })}>Remplacer ce site</button>}
                {publish.reason === "secrets" && (
                  <>
                    {canFix && <button type="button" className="hz-btn" onClick={() => { onFix(`Une clé secrète est écrite dans ces fichiers, retire-la du code sans la recopier dans ta réponse :\n${publish.detail}`); onClose(); }}>Demander à l'agent de la retirer</button>}
                    <button type="button" className="fg-link" onClick={() => go({ allowSecrets: true })}>Ce n'est pas un secret, publier</button>
                  </>
                )}
              </div>
            )}
            {!project.web && <p>Cette app a besoin d'un serveur : GitHub Pages n'héberge que des pages web. Vous pouvez quand même mettre son code sur GitHub.</p>}
            <label className="fg-label">
              Nom
              <input value={name} onChange={(e) => setName(e.target.value)} disabled={Boolean(project.repo && project.publishedAt)} spellCheck={false} autoCapitalize="off" />
            </label>
            <p className="fg-future">{codeOnly ? `github.com/${login}/${slug}` : `${login.toLowerCase()}.github.io/${slug}`}</p>
            <fieldset disabled={Boolean(project.publishedAt)}>
              <legend>Qui peut voir</legend>
              <label><input type="radio" name="who" checked={!isPrivate} onChange={() => setPrivate(false)} /><span>Tout le monde<small>{project.web ? "L'app et son code sont publics." : "Le code est public."}</small></span></label>
              <label><input type="radio" name="who" checked={isPrivate} onChange={() => setPrivate(true)} /><span>Moi seulement<small>Le code est sauvegardé, sans mise en ligne.</small></span></label>
            </fieldset>
            <button className="hz-btn hz-btn-primary fg-go">{codeOnly ? "Envoyer le code" : project.siteUrl ? "Mettre à jour" : "Mettre en ligne"}</button>
          </form>
        )}
    </Sheet>
  );
};
