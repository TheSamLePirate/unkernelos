/** Linux programs: the list, and one app's page with its install, live. */
import { ArrowLeft, Copy, Download, ExternalLink, Play, RotateCcw, Square, Trash2, X } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { appById, APPS, CATEGORIES } from "../../../core/linux-apps/catalog.ts";
import { linuxApps, unmetNeeds, useLinuxApps, type AppActivity, type StoreSnapshot, type UnmetNeed } from "../../../core/linux-apps/service.ts";
import type { AppCategory, LinuxApp } from "../../../core/linux-apps/types.ts";
import { useVm } from "../../../core/runtime.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { Button, ConfirmButton, formatBytes, formatMiB, Note, Progress } from "../settings/kit.tsx";
import { useConfig } from "../settings/use-config.ts";
import { GLYPHS } from "./glyphs.ts";
import { matches } from "./search.ts";

export const AppTile: React.FC<{ id: string; name: string; large?: boolean }> = ({ id, name, large }) => {
  const g = GLYPHS[id];
  return (
    <span className="st-tile" data-large={large ? "" : undefined} style={g && { background: g.color }} aria-hidden>
      {g ? (
        <svg viewBox={g.viewBox} fill="currentColor" dangerouslySetInnerHTML={{ __html: g.svg }} />
      ) : (
        <span style={{ fontSize: large ? 28 : 17, fontWeight: 600 }}>{name.slice(0, 1)}</span>
      )}
    </span>
  );
};

const useNeeds = (): ((app: LinuxApp) => UnmetNeed[]) => {
  const cfg = useConfig();
  const x11 = useLinuxApps().x11;
  const webgpu = useVm((s) => s.webgpuAvailable);
  const cpus = useVm((s) => s.cpus);
  return (app) => unmetNeeds(app, cfg, { x11, webgpu, cpus });
};

const activityLine = (a: AppActivity): string => {
  if (a.phase === "queued") return "En attente de l’installation en cours";
  const { label, bytes, percent } = a.progress;
  if (!bytes) return `${label} · ${Math.round(percent)} %`;
  const rate = a.speed ? ` · ${formatBytes(a.speed)}/s` : "";
  return `${formatBytes(bytes.done)} sur ${formatBytes(bytes.total)}${rate}`;
};

const timeLeft = (a: AppActivity): string | null => {
  const b = a.progress.bytes;
  if (!b || !a.speed || a.speed < 1000) return null;
  const s = (b.total - b.done) / a.speed;
  return s < 60 ? "moins d’une minute" : `environ ${Math.round(s / 60)} min`;
};

/** The one thing to do now with an app. */
const MainAction: React.FC<{ app: LinuxApp; snap: StoreSnapshot; blocked: boolean; primary?: boolean }> = ({ app, snap, blocked, primary }) => {
  const st = snap.apps[app.id];
  const act = snap.activity[app.id];
  const kind = primary ? "primary" : "plain";
  if (act?.phase === "queued" || act?.phase === "running")
    return act.progress.locked ? (
      <span className="uk-dim uk-small" title="Des paquets s’installent : arrêter maintenant les laisserait à moitié en place.">
        Ne s’interrompt pas
      </span>
    ) : (
      <Button icon={X} aria-label={`Annuler : ${app.name}`} onClick={() => linuxApps.cancel(app.id)}>
        {primary ? "Annuler" : undefined}
      </Button>
    );
  if (act)
    return (
      <Button kind={kind} icon={RotateCcw} disabled={!snap.ready} onClick={() => (act.kind === "install" ? linuxApps.install(app.id) : linuxApps.uninstall(app.id))}>
        Réessayer
      </Button>
    );
  if (st?.installed)
    return (
      <Button kind={kind} icon={primary ? Play : undefined} busy={snap.opening[app.id] !== undefined} disabled={!snap.ready} onClick={() => linuxApps.open(app.id)}>
        Ouvrir
      </Button>
    );
  return (
    <Button kind={kind} icon={primary ? Download : undefined} disabled={!snap.ready || blocked} onClick={() => linuxApps.install(app.id)}>
      Installer
    </Button>
  );
};

const Item: React.FC<{ app: LinuxApp; snap: StoreSnapshot; blocked: boolean; onOpen: () => void }> = ({ app, snap, blocked, onOpen }) => {
  const act = snap.activity[app.id];
  const st = snap.apps[app.id];
  const busy = act && (act.phase === "running" || act.phase === "queued");
  return (
    <div className="st-item" data-app={app.id}>
      <button type="button" className="st-main" onClick={onOpen} aria-label={`${app.name} : détails`}>
        <AppTile id={app.id} name={app.name} />
        <span className="st-text">
          <span className="st-name">
            {app.name}
            {app.experimental ? <small>expérimental</small> : !st?.installed && !busy ? <small>{formatMiB(app.sizeMiB)}</small> : null}
          </span>
          {busy ? (
            <>
              <span className="st-line uk-num" style={{ WebkitLineClamp: 1 }}>
                {activityLine(act)}
              </span>
              <Progress percent={act.progress.percent} label={`Installation de ${app.name}`} />
            </>
          ) : act ? (
            <span className="st-line uk-danger">{act.error}</span>
          ) : snap.launchError[app.id] ? (
            <span className="st-line uk-danger">N’a pas démarré. Voir les détails.</span>
          ) : snap.opening[app.id] !== undefined ? (
            <span className="st-line">Démarrage…</span>
          ) : (
            <span className="st-line">{app.tagline}</span>
          )}
        </span>
      </button>
      <MainAction app={app} snap={snap} blocked={blocked} />
    </div>
  );
};

/** The job's log, followed while it grows, left alone when the reader scrolls up. */
const JobLog: React.FC<{ id: string }> = ({ id }) => {
  useLinuxApps();
  const lines = linuxApps.logOf(id);
  const ref = useRef<HTMLPreElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [lines]);
  if (!lines.length) return null;
  return (
    <details>
      <summary className="uk-muted" style={{ cursor: "pointer", minHeight: 32 }}>
        Journal
      </summary>
      <pre
        ref={ref}
        className="uk-log"
        tabIndex={0}
        aria-label="Journal de l’opération"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {lines.slice(-400).join("\n")}
      </pre>
      <div className="uk-actions" style={{ marginTop: 8 }}>
        <Button
          kind="quiet"
          icon={Copy}
          onClick={() =>
            void navigator.clipboard?.writeText(lines.join("\n")).then(
              () => wmStore.pushToast("Journal copié", `${lines.length} lignes`, "info"),
              () => wmStore.pushToast("Copie refusée", "Le navigateur n’a pas donné accès au presse-papiers.", "warn"),
            )
          }
        >
          Copier le journal
        </Button>
      </div>
    </details>
  );
};

const Needs: React.FC<{ unmet: UnmetNeed[] }> = ({ unmet }) =>
  unmet.length ? (
    <Note tone="warn">
      {unmet.map((n) => (
        <p key={n.text}>{n.text}.</p>
      ))}
      {unmet.some((n) => n.tab) ? (
        <div className="uk-actions">
          <Button onClick={() => wmStore.openApp("settings", { tab: unmet.find((n) => n.tab)!.tab })}>Ouvrir les réglages</Button>
        </div>
      ) : null}
    </Note>
  ) : null;

export const AppPage: React.FC<{ id: string; onBack: () => void }> = ({ id, onBack }) => {
  const app = appById(id);
  const snap = useLinuxApps();
  const needs = useNeeds();
  const port = app?.launch.kind === "service" ? app.launch.port : 0;
  const up = useVm((s) => s.detectedPorts.some((p) => p.port === port));
  if (!app) return null;
  const st = snap.apps[id];
  const act = snap.activity[id];
  const unmet = needs(app);
  const blocked = unmet.some((n) => n.blocking);
  const running = act?.phase === "running" || act?.phase === "queued";
  const svc = app.launch.kind === "service" ? app.launch : null;
  const tight = snap.freeMiB !== null && !st?.installed && snap.freeMiB < app.sizeMiB * 1.15 + app.downloadMiB;
  return (
    <div className="uk-scroll">
      <div className="st-page">
        <Button kind="quiet" icon={ArrowLeft} onClick={onBack}>
          Toutes les applications
        </Button>
        <div className="st-page-head">
          <AppTile id={id} name={app.name} large />
          <div>
            <h1>{app.name}</h1>
            <p className="uk-muted">{app.tagline}</p>
          </div>
          <div className="uk-actions">
            <MainAction app={app} snap={snap} blocked={blocked || tight} primary />
          </div>
        </div>

        {running ? (
          <div className="st-progress" role="status">
            <Progress percent={act.progress.percent} label={`Installation de ${app.name}`} />
            <div className="st-progress-line uk-muted uk-num">
              <span>{act.progress.bytes ? `${act.progress.label} : ${activityLine(act)}` : activityLine(act)}</span>
              <span>{timeLeft(act)}</span>
            </div>
            <p className="uk-dim uk-small">Vous pouvez fermer cette fenêtre : l’installation continue dans la machine.</p>
          </div>
        ) : null}
        {act?.phase === "failed" || act?.phase === "interrupted" ? (
          <Note tone="danger">
            <strong>{act.kind === "install" ? "L’installation n’est pas terminée." : "La suppression n’est pas terminée."}</strong>
            <p>{act.error}</p>
            <div className="uk-actions">
              <Button kind="quiet" onClick={() => linuxApps.dismiss(id)}>
                Ignorer
              </Button>
            </div>
          </Note>
        ) : null}
        {snap.launchError[id] ? (
          <Note tone="danger">
            <strong>{app.name} n’a pas démarré.</strong>
            <p className="uk-mono">{snap.launchError[id]}</p>
          </Note>
        ) : null}
        {snap.opening[id] !== undefined && !svc ? <p className="uk-muted" role="status">Démarrage. La fenêtre s’ouvrira toute seule ; le premier lancement est le plus long.</p> : null}
        {app.experimental ? (
          <Note tone="warn">
            <strong>Expérimental.</strong> {app.experimental}
          </Note>
        ) : null}
        <Needs unmet={unmet} />
        {tight ? (
          <Note tone="warn">
            Il faut environ {formatMiB(app.sizeMiB * 1.15 + app.downloadMiB)} libres, il en reste {formatMiB(snap.freeMiB!)}.
          </Note>
        ) : null}
        <JobLog id={id} />

        <dl className="st-facts">
          {st?.version ? (
            <div>
              <dt>Version</dt>
              <dd>{st.version}</dd>
            </div>
          ) : null}
          <div>
            <dt>Place sur le disque</dt>
            <dd>{formatMiB(app.sizeMiB)}</dd>
          </div>
          {!st?.installed ? (
            <div>
              <dt>À télécharger</dt>
              <dd>{formatMiB(app.downloadMiB)}</dd>
            </div>
          ) : null}
          <div>
            <dt>S’ouvre dans</dt>
            <dd>{app.launch.kind === "window" ? "sa fenêtre" : app.launch.kind === "terminal" ? "un terminal" : svc?.web ? `un aperçu, port ${svc.port}` : `un terminal, port ${svc?.port}`}</dd>
          </div>
          <div>
            <dt>Source</dt>
            <dd>{app.packages?.length ? "Debian" : app.downloads?.length ? new URL(app.downloads[0]!.url).hostname : app.source ?? "système"}</dd>
          </div>
        </dl>
        {app.hint ? <p className="uk-muted" style={{ marginTop: 10 }}>{app.hint}</p> : null}
        {app.packages?.length ? (
          <p className="uk-dim uk-small" style={{ marginTop: 10 }}>
            Même chose à la main : <code>sudo apt install {app.packages.join(" ")}</code>
          </p>
        ) : null}

        {st?.installed && !running ? (
          <div className="uk-actions">
            {svc && up ? (
              <Button icon={Square} onClick={() => linuxApps.stop(id)}>
                Arrêter le serveur
              </Button>
            ) : null}
            {svc?.web ? (
              <Button icon={ExternalLink} onClick={() => linuxApps.open(id)}>
                Afficher la page
              </Button>
            ) : null}
            {st.included ? (
              <span className="uk-dim uk-small">Fourni avec le système.</span>
            ) : (
              <ConfirmButton
                icon={Trash2}
                confirm="Désinstaller"
                question={`Retirer ${app.name} de la machine ? Vos documents et vos réglages restent.`}
                onConfirm={() => linuxApps.uninstall(id)}
              >
                Désinstaller
              </ConfirmButton>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export const LinuxAppList: React.FC<{ query: string; onOpen: (id: string) => void }> = ({ query, onOpen }) => {
  const snap = useLinuxApps();
  const needs = useNeeds();
  const phase = useVm((s) => s.phase);
  const [cat, setCat] = useState<AppCategory | "all" | "mine">("all");
  useEffect(() => {
    void linuxApps.refresh();
  }, []);
  const label = (c: AppCategory) => CATEGORIES.find((x) => x.id === c)!.label;
  const found = useMemo(() => APPS.filter((a) => !query.trim() || matches(query, a.name, a.tagline, a.keywords, label(a.category))), [query]);
  const mine = found.filter((a) => snap.activity[a.id] || (snap.apps[a.id]?.installed && !snap.apps[a.id]?.included));
  const blocked = found.filter((a) => needs(a).some((n) => n.blocking));

  const item = (a: LinuxApp) => <Item key={a.id} app={a} snap={snap} blocked={blocked.includes(a)} onOpen={() => onOpen(a.id)} />;
  const group = (title: string, apps: LinuxApp[]) =>
    apps.length ? (
      <section key={title}>
        <h2>{title}</h2>
        <div className="st-grid">{apps.map(item)}</div>
      </section>
    ) : null;

  return (
    <>
      <div className="st-chips" role="group" aria-label="Catégories">
        {[{ id: "all" as const, label: "Tout" }, { id: "mine" as const, label: "Installées" }, ...CATEGORIES].map((c) => (
          <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      {phase !== "running" && !snap.ready ? (
        <Note>{phase === "suspended" ? "La machine est en pause : reprenez-la pour installer une application." : "La machine démarre. Les boutons s’activent dès qu’elle répond."}</Note>
      ) : null}
      {found.length === 0 ? (
        <div className="uk-empty">
          Rien pour « {query} ». Le terminal connaît les 60 000 paquets de Debian : <code>apt search {query.trim()}</code>
        </div>
      ) : cat === "mine" ? (
        mine.length ? group("Installées", mine) : <div className="uk-empty">Rien d’installé pour l’instant.</div>
      ) : cat === "all" ? (
        <>
          {query.trim() ? group("Résultats", found) : <>{group("Installées", mine)}{CATEGORIES.map((c) => group(c.label, found.filter((a) => a.category === c.id && !mine.includes(a))))}</>}
        </>
      ) : (
        group(label(cat), found.filter((a) => a.category === cat)) ?? <div className="uk-empty">Rien ici pour cette recherche.</div>
      )}
      {snap.freeMiB !== null ? <p className="uk-dim uk-small" style={{ marginTop: 18 }}>{formatMiB(snap.freeMiB)} libres sur le disque de la machine.</p> : null}
    </>
  );
};
