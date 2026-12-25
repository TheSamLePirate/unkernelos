import { Effect } from "effect";
import { Eraser, Globe, Loader2, Pause, Play, Radar, RefreshCw, Search, Send, Server } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { networkStore, useNetworkTraffic, type NetworkLogEntry } from "../../core/network-store.ts";
import { appRuntime, useVm, VmService } from "../../core/runtime.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { Pairs } from "./ApiClientApp.tsx";
import { formatBytes } from "./settings/kit.tsx";
import { isLocal, pretty, sendHttp, statusTone } from "./shared/http.ts";
import { Back, clock, CopyButton, Empty, IconButton, Note, Tabs } from "./shared/tool.tsx";

type Filter = "all" | "2xx" | "3xx" | "err" | "json";
const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "all", label: "Toutes" },
  { value: "2xx", label: "Réussies" },
  { value: "3xx", label: "Redirections" },
  { value: "err", label: "En erreur" },
  { value: "json", label: "JSON" },
];
const SOURCES: Readonly<Record<NetworkLogEntry["source"], string>> = { "preview-sw": "navigateur", "api-client": "requêtes web", probe: "test" };
const failed = (e: NetworkLogEntry) => !e.pending && (e.status >= 400 || e.status === 0 || Boolean(e.error));

export const NetworkInspectorApp: React.FC = () => {
  const { entries, recording } = useNetworkTraffic();
  const ports = useVm((s) => s.detectedPorts);
  const [view, setView] = useState<"traffic" | "ports">("traffic");
  const [pane, setPane] = useState<"list" | "detail">("list");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [address, setAddress] = useState("");
  const [testing, setTesting] = useState(false);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter === "2xx" && !(e.status >= 200 && e.status < 300)) return false;
      if (filter === "3xx" && !(e.status >= 300 && e.status < 400)) return false;
      if (filter === "err" && !failed(e)) return false;
      if (filter === "json" && !e.contentType.toLowerCase().includes("json")) return false;
      return !q || `${e.method} ${e.url} ${e.status} ${e.contentType}`.toLowerCase().includes(q);
    });
  }, [entries, filter, query]);
  const selected = shown.find((e) => e.id === selectedId) ?? shown[0];
  const slowest = useMemo(() => Math.max(50, ...shown.map((e) => e.durationMs)), [shown]);

  const fallback = `http://127.0.0.1:${ports[0]?.port ?? 3000}/`;
  const test = async (url: string, from?: NetworkLogEntry) => {
    setTesting(true);
    setView("traffic");
    // The journal itself shows the result, good or bad.
    await sendHttp({ method: from?.method ?? "GET", url, target: "browser", headers: Object.fromEntries(from?.reqHeaders ?? []), body: from?.reqBody ?? "" }, "probe").catch((e) => {
      if (!networkStore.getSnapshot().recording || !/^https?:/.test(url)) wmStore.pushToast("Test impossible", String(e.message ?? e), "error");
    });
    setTesting(false);
    setSelectedId("");
  };

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <Tabs label="Vue" className="tl-grow" value={view} onChange={setView} tabs={[{ id: "traffic", label: "Requêtes", count: entries.length }, { id: "ports", label: "Serveurs", count: ports.length }]} />
        <button type="button" className="hz-btn" onClick={() => networkStore.setRecording(!recording)} aria-pressed={!recording} title={recording ? "Ne plus noter les requêtes" : "Noter de nouveau les requêtes"}>
          {recording ? <Pause size={15} /> : <Play size={15} />}{recording ? "Pause" : "Reprendre"}
        </button>
        <IconButton label="Effacer la liste" icon={Eraser} disabled={!entries.length} onClick={() => networkStore.clear()} />
      </div>
      <form className="tl-bar" onSubmit={(e) => { e.preventDefault(); void test(address.trim() || fallback); }}>
        <input className="tl-field tl-mono" aria-label="Adresse à tester" inputMode="url" autoCapitalize="off" spellCheck={false} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={fallback} />
        <button className="hz-btn hz-btn-primary" disabled={testing}>{testing ? <Loader2 size={15} className="tl-spin" /> : <Radar size={15} />}Tester</button>
      </form>

      {view === "ports" ? <Ports onTest={(p) => void test(`http://127.0.0.1:${p}/`)} /> : entries.length === 0 ? (
        <Empty icon={Radar} title={recording ? "En attente de requêtes" : "En pause"}>
          {recording ? "Ouvrez une de vos apps dans le Navigateur, ou testez une adresse ci-dessus : chaque requête apparaîtra ici avec sa réponse et sa durée." : "Choisissez « Reprendre » pour noter de nouveau les requêtes."}
        </Empty>
      ) : (
        <div className="tl-panes !grid-cols-[minmax(320px,1fr)_minmax(0,1fr)] @max-[760px]/tl:!grid-cols-1" data-pane={pane}>
          <div className="tl-pane">
            <div className="tl-row border-b border-(--hz-line) p-2.5">
              <input type="search" className="tl-field" aria-label="Filtrer" placeholder="Filtrer" value={query} onChange={(e) => setQuery(e.target.value)} />
              <select className="tl-field" data-auto aria-label="Montrer" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>{FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</select>
            </div>
            {shown.length === 0 ? <Empty icon={Search} title="Aucune requête de ce type" /> : (
              <ul className="tl-scroll tl-list">
                {shown.map((e) => (
                  <li key={e.id}>
                    <button type="button" className="tl-item !grid-cols-[34px_minmax(0,1fr)_auto]" aria-current={e.id === selected?.id} title={e.url} onClick={() => { setSelectedId(e.id); setPane("detail"); }}>
                      <b className={`tl-num font-semibold ${e.pending ? "tl-dim" : statusTone(e.status)}`}>{e.pending ? "…" : e.status || "Non"}</b>
                      <strong>{e.method} {e.path}</strong>
                      <small className="tl-num">{e.durationMs} ms</small>
                      <span className="!col-start-2 !col-end-3">{e.port ? `port ${e.port}` : SOURCES[e.source]}{e.contentType ? `, ${e.contentType.split(";")[0]}` : ""}</span>
                      <span aria-hidden className="!col-start-3 !col-end-4 h-1 w-14 overflow-hidden rounded-full bg-(--hz-raised)"><i className="block h-full rounded-full" style={{ width: `${Math.max(4, (e.durationMs / slowest) * 100)}%`, background: failed(e) ? "var(--hz-danger)" : "var(--hz-accent)" }} /></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="tl-pane">{selected && <Exchange key={selected.id} entry={selected} onBack={() => setPane("list")} onReplay={() => void test(selected.url, selected)} />}</div>
        </div>
      )}
    </div>
  );
};

const Exchange: React.FC<{ entry: NetworkLogEntry; onBack: () => void; onReplay: () => void }> = ({ entry: e, onBack, onReplay }) => {
  const [part, setPart] = useState<"response" | "request" | "headers">("response");
  return (
    <>
      <div className="tl-bar">
        <Back label="Toutes les requêtes" onClick={onBack} />
        <Tabs label="Détail" className="tl-grow" value={part} onChange={setPart} tabs={[{ id: "response", label: "Réponse" }, { id: "request", label: "Envoi" }, { id: "headers", label: "En-têtes" }]} />
        <IconButton label="Envoyer de nouveau" icon={RefreshCw} onClick={onReplay} />
        <CopyButton text={() => networkStore.toCurl(e)} title="Copier en commande curl" />
        <IconButton label="Modifier dans Requêtes web" icon={Send} onClick={() => wmStore.openRequestInApiClient({ method: e.method, url: e.url, target: e.port || isLocal(e.url) ? "vm" : "browser", headers: e.reqHeaders, body: e.reqBody })} />
      </div>
      <div className="tl-scroll">
        <div className="tl-page !gap-4">
          <div>
            <p className="tl-mono break-all select-text">{e.method} {e.url}</p>
            <p className="tl-small tl-num">{e.pending ? "En attente de la réponse" : <><span className={statusTone(e.status)}>{e.status || "Pas de réponse"} {e.statusText}</span>, {e.durationMs} ms, {formatBytes(e.resSize)}, à {clock(e.timestamp)}</>}</p>
          </div>
          {e.error && <Note tone="bad">{e.error}</Note>}
          {part === "response" && !e.error && <pre className="tl-out">{pretty(e.resBody) || (e.pending ? "…" : "Réponse vide.")}</pre>}
          {part === "request" && (e.reqBody ? <pre className="tl-out">{pretty(e.reqBody)}</pre> : <p className="tl-muted">Rien n’a été envoyé avec cette requête.</p>)}
          {part === "headers" && (
            <>
              <section className="tl-section"><h3>Reçus</h3><Pairs pairs={e.resHeaders} /></section>
              <section className="tl-section"><h3>Envoyés</h3><Pairs pairs={e.reqHeaders} /></section>
            </>
          )}
        </div>
      </div>
    </>
  );
};

const SOCKETS = `(command -v ss >/dev/null && ss -tulnp 2>/dev/null) || (command -v netstat >/dev/null && netstat -tulnp 2>/dev/null) || cat /proc/net/tcp`;
const Ports: React.FC<{ onTest: (port: number) => void }> = ({ onTest }) => {
  const ports = useVm((s) => s.detectedPorts);
  const [sockets, setSockets] = useState("");
  const refresh = async () => {
    const r = await appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (v) => v.execShell(SOCKETS))));
    setSockets(r._tag === "Right" ? r.right.stdout.trim() : "La machine Linux ne répond pas.");
  };
  useEffect(() => { void refresh(); }, [ports]);
  return (
    <div className="tl-scroll">
      <div className="tl-page">
        {ports.length === 0 ? <Empty icon={Server} title="Aucun serveur actif">Lancez un serveur depuis Forge, l’éditeur ou un terminal : il apparaîtra ici tout seul.</Empty> : (
          <ul className="tl-list tl-lines">
            {ports.map((p) => (
              <li key={p.port} className="min-h-13 gap-2">
                <span className="tl-dot" data-on /><strong className="tl-grow tl-num font-medium">Port {p.port}</strong>
                <button type="button" className="hz-btn" onClick={() => onTest(p.port)}>Tester</button>
                <button type="button" className="hz-btn" onClick={() => wmStore.openPreview(p.port, "/")}><Globe size={15} />Ouvrir</button>
              </li>
            ))}
          </ul>
        )}
        <details>
          <summary>Détail : toutes les connexions ouvertes par Linux</summary>
          <div className="tl-section mt-3"><button type="button" className="hz-btn justify-self-start" onClick={() => void refresh()}><RefreshCw size={15} />Actualiser</button><pre className="tl-out !whitespace-pre">{sockets || "Aucune."}</pre></div>
        </details>
      </div>
    </div>
  );
};
