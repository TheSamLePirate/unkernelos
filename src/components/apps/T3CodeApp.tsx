import { Effect } from "effect";
import { Ellipsis, ExternalLink, FolderPlus, KeyRound, Loader2, Play, Plug, RefreshCw, Sparkles, Square, Download } from "lucide-react";
import React, { useEffect, useState } from "react";
import { modStore } from "../../core/mod-store.ts";
import { reactiveEngine, useReactiveMod } from "../../core/reactive-mod-engine.ts";
import { appRuntime, VmService } from "../../core/runtime.ts";
import { t3CodeStore, useT3Code, type T3CodeState } from "../../core/t3code-store.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { CopyButton, Empty, homePath, IconButton, Note, Popover, Segmented, Tabs } from "./shared/tool.tsx";

const number = (n: number) => n.toLocaleString("fr");
const dollars = (n: number) => n.toLocaleString("fr", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 });
const THREAD: Readonly<Record<string, string>> = {
  running: "Au travail", working: "Au travail", starting: "Démarre", preparing: "Démarre", queued: "En file",
  waiting: "Attend votre réponse", approval: "Attend votre accord", pending: "Attend votre accord", idle: "Au repos", error: "En erreur", failed: "En erreur", completed: "Terminé", done: "Terminé",
};

export const T3CodeApp: React.FC = () => {
  const t3 = useT3Code();
  const { activeWorkspaceDir: dir } = useWm();
  const [view, setView] = useState<"app" | "activity" | "logs">("app");
  const [reload, setReload] = useState(0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => { void t3CodeStore.refreshProbe(); }, []);

  const live = t3.status === "running" && Boolean(t3.embedUrl);
  const busy = t3.status === "starting" || t3.status === "installing";
  const start = () => void t3CodeStore.startVmDaemon(dir);

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <Tabs
          label="Vue" className="tl-grow" value={view} onChange={setView}
          tabs={[{ id: "app", label: "Agents" }, { id: "activity", label: "Activité et coûts" }, { id: "logs", label: "Journal" }]}
        />
        {live && t3.mode === "vm" && <button type="button" className="hz-btn tl-wide" onClick={() => void t3CodeStore.stopVmDaemon()}><Square size={14} />Arrêter</button>}
        <Connection t3={t3} onChange={() => setReload((k) => k + 1)} />
        <IconButton label="Autres actions" icon={Ellipsis} onClick={(e) => setMenu(below(e))} />
      </div>

      {view === "app" && (live ? (
        <iframe key={`${t3.embedUrl}-${reload}`} src={t3.embedUrl!} title="T3 Code" allow="clipboard-read; clipboard-write; microphone" className="min-h-0 w-full flex-1 border-0" />
      ) : (
        <div className="tl-scroll">
          <Empty
            icon={Sparkles} title={busy ? (t3.status === "installing" ? "Installation de T3 Code" : "Démarrage de T3 Code") : "Plusieurs agents, un seul tableau de bord"}
            actions={(
              <button type="button" className="hz-btn hz-btn-primary" disabled={busy} onClick={start}>
                {busy ? <Loader2 size={15} className="tl-spin" /> : <Play size={15} />}
                {busy ? "Un instant…" : t3.binaryInstalled ? "Démarrer" : "Installer et démarrer"}
              </button>
            )}
          >
            {busy ? "Cela peut prendre une minute la première fois." : <>T3 Code fait travailler Claude Code, Pi ou Codex en parallèle et vous prévient quand l’un d’eux attend votre accord. Il s’ouvrira sur <strong>{homePath(dir)}</strong>.</>}
          </Empty>
          <div className="tl-page !pt-0">
            {t3.error && <Note tone="bad">T3 Code n’a pas démarré.<details><summary>Détail</summary><pre className="tl-out mt-2">{t3.error}</pre></details></Note>}
            <Agents t3={t3} />
          </div>
        </div>
      ))}
      {view === "activity" && <Activity t3={t3} />}
      {view === "logs" && (
        <div className="tl-scroll">
          <div className="tl-page">
            <div className="tl-between">
              <p className="tl-muted">{t3.binaryInstalled ? <span title="/usr/local/bin/t3">T3 Code {t3.version ?? ""} est installé.</span> : "T3 Code n’est pas installé."}{t3.pid ? <span className="tl-dim"> Processus {t3.pid}, port {t3.port}.</span> : null}</p>
              <div className="tl-actions">
                <button type="button" className="hz-btn" disabled={busy} onClick={() => void t3CodeStore.installInVm()}><Download size={15} />{t3.binaryInstalled ? "Mettre à jour" : "Installer"}</button>
                {t3.logs && <CopyButton text={t3.logs} label="Copier" />}
              </div>
            </div>
            {t3.logs ? <pre className="tl-out">{t3.logs}</pre> : <Empty title="Journal vide">Les messages de T3 Code s’affichent ici après son démarrage.</Empty>}
          </div>
        </div>
      )}

      {menu && (
        <ActionMenu
          label="T3 Code" at={menu} close={() => setMenu(null)}
          actions={[
            t3.mode === "vm" && t3.binaryInstalled && { icon: FolderPlus, label: "Ajouter le projet ouvert", run: () => void t3CodeStore.addProject(dir) },
            { icon: RefreshCw, label: "Actualiser", run: () => { void t3CodeStore.refreshProbe(); setReload((k) => k + 1); } },
            t3.embedUrl && { icon: ExternalLink, label: "Ouvrir dans un onglet", run: () => window.open(t3.embedUrl!, "_blank", "noopener,noreferrer") },
            {
              icon: KeyRound, label: "Donner mes clés aux agents",
              run: () => void appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (v) => v.syncCredentials()))).then((r) =>
                r._tag === "Right"
                  ? wmStore.pushToast("Clés transmises", "Les agents de la machine Linux peuvent les utiliser.", "success")
                  : wmStore.pushToast("Clés non transmises", "La machine Linux ne répond pas.", "error")),
            },
            live && t3.mode === "vm" && { icon: Square, label: "Arrêter T3 Code", run: () => void t3CodeStore.stopVmDaemon() },
          ]}
        />
      )}
    </div>
  );
};

const Connection: React.FC<{ t3: T3CodeState; onChange: () => void }> = ({ t3, onChange }) => {
  const [url, setUrl] = useState(t3.remoteUrl);
  useEffect(() => setUrl(t3.remoteUrl), [t3.remoteUrl]);
  return (
    <Popover label="Où tourne T3 Code" icon={Plug}>
      <form className="tl-form" onSubmit={(e) => { e.preventDefault(); t3CodeStore.setRemoteUrl(url); onChange(); (e.currentTarget.closest("[popover]") as HTMLElement).hidePopover(); }}>
        <h3>Où tourne T3 Code ?</h3>
        <Segmented label="Où tourne T3 Code" value={t3.mode} options={[{ value: "vm", label: "Ici" }, { value: "remote", label: "Sur un autre ordinateur" }]} onChange={(m) => t3CodeStore.setMode(m)} />
        {t3.mode === "remote" ? (
          <>
            <label className="tl-label">Adresse du serveur<input className="tl-field tl-mono" type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:3773" /></label>
            <button className="hz-btn justify-self-start">Se connecter</button>
          </>
        ) : <p className="tl-small">Dans la machine Linux, port {t3.port}.</p>}
      </form>
    </Popover>
  );
};

const Agents: React.FC<{ t3: T3CodeState }> = ({ t3 }) => (
  <section className="tl-section">
    <h2>Agents disponibles</h2>
    <ul className="tl-list tl-lines">
      {t3.metrics.providers.map((p) => (
        <li key={p.id} className="min-h-11 gap-2.5 px-1"><span className="tl-dot" data-on={p.installed || undefined} /><strong className="tl-grow font-medium">{p.name}</strong><span className="tl-tag">{p.installed ? p.version?.replace(/^installed$|\s*\(.*$/g, "") || "Installé" : p.statusLabel}</span></li>
      ))}
    </ul>
  </section>
);

const Figure: React.FC<{ label: string; value: string; note: string }> = ({ label, value, note }) => (
  <div><dt className="tl-muted">{label}</dt><dd className="tl-num text-[length:var(--hz-text-2xl)] leading-tight font-semibold">{value}</dd><dd className="tl-small">{note}</dd></div>
);

const Activity: React.FC<{ t3: T3CodeState }> = ({ t3 }) => {
  const m = t3.metrics;
  const { horizonEnabled } = useWm();
  const { surfaces } = useReactiveMod();
  const surface = (id: string, label: string) => {
    const s = surfaces.find((x) => x.id === id);
    return s && <label key={id} className="tl-check"><input type="checkbox" checked={s.enabled} onChange={() => reactiveEngine.upsertSurface({ ...s, enabled: !s.enabled })} />{label}</label>;
  };
  return (
    <div className="tl-scroll">
      <div className="tl-page">
        {t3.mode === "remote" && <Note>Ces chiffres viennent de la machine Linux, pas du serveur distant.</Note>}
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-6">
          <Figure label="Conversations actives" value={number(m.threadsActive)} note={`${number(m.threadsTotal)} au total, ${number(m.threadsWaiting)} en attente`} />
          <Figure label="Tokens" value={number(m.tokensTotal)} note={`${number(m.tokensInput)} lus, ${number(m.tokensOutput)} écrits, ${number(m.tokensCacheRead)} en cache`} />
          <Figure label="Coût estimé" value={dollars(m.costTodayUsd)} note="Depuis l’installation. Un abonnement peut le couvrir." />
        </dl>
        <section className="tl-section">
          <h2>Conversations récentes</h2>
          {m.recentThreads.length === 0 ? <p className="tl-muted">Aucune pour le moment. Démarrez T3 Code et confiez une première tâche à un agent.</p> : (
            <ul className="tl-list tl-lines">
              {m.recentThreads.map((th) => (
                <li key={th.id} className="min-h-12 gap-3 px-1 py-1.5">
                  <div className="tl-grow"><p className="tl-cut">{th.title}</p><p className="tl-small">{th.isSubagent ? "Sous-agent, " : ""}{th.provider}</p></div>
                  <span className="tl-tag">{THREAD[th.status] ?? th.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <Agents t3={t3} />
        <section className="tl-section">
          <h2>Sur le bureau</h2>
          <div>
            {!horizonEnabled && surface("surf-t3-topbar-metrics", "Conversations et coût dans la barre du haut")}
            {!horizonEnabled && surface("surf-t3-3d-command-deck", "Panneau dans le bureau 3D")}
            {surface("surf-hud-telemetry", "Mesures de la machine et des agents par-dessus le bureau")}
          </div>
          <button
            type="button" className="hz-btn justify-self-start"
            onClick={() => {
              modStore.setBackdropImage(null);
              modStore.setActiveShaderMod("shader-telemetry-reactor");
              wmStore.pushToast("Fond d’écran changé", "Il réagit à l’activité des agents. Pour revenir en arrière : Personnalisation.", "success");
            }}
          >Fond d’écran animé par l’activité</button>
        </section>
      </div>
    </div>
  );
};
