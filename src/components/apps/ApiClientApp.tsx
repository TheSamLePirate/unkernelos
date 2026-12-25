import { Effect } from "effect";
import { BookmarkPlus, List, Loader2, Plus, Send, Trash2 } from "lucide-react";
import React, { useEffect, useState } from "react";
import { SettingsService, useSubscriptionRef, useVm } from "../../core/runtime.ts";
import { DEFAULT_CREDENTIALS } from "../../core/schema.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { askConfirm, askText } from "../horizon/ask.ts";
import { formatBytes } from "./settings/kit.tsx";
import { sq } from "./shared/agent-shell.ts";
import { isLocal, pretty, sendHttp, statusTone, type HttpResponse } from "./shared/http.ts";
import { CopyButton, Empty, errorText, IconButton, Note, onRunKey, Tabs } from "./shared/tool.tsx";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
type HttpMethod = (typeof METHODS)[number];

interface KvPair {
  readonly id: string;
  readonly key: string;
  readonly value: string;
  readonly enabled: boolean;
}
interface SavedRequest {
  readonly id: string;
  readonly name: string;
  readonly method: HttpMethod;
  readonly url: string;
  readonly target: "vm" | "browser";
  readonly headers: readonly KvPair[];
  readonly body: string;
}

const STORAGE_KEY = "unkernelos:api-client:v1";
const DEFAULT_SAVED: SavedRequest[] = [
  { id: "preset-echo", name: "Exemple : une tâche en JSON", method: "GET", url: "https://jsonplaceholder.typicode.com/todos/1", target: "browser", headers: [], body: "" },
  { id: "preset-local", name: "Mon serveur (port 3000)", method: "GET", url: "http://127.0.0.1:3000/", target: "vm", headers: [{ id: "h1", key: "Accept", value: "application/json, text/html", enabled: true }], body: "" },
  { id: "preset-gh", name: "Mon compte GitHub", method: "GET", url: "https://api.github.com/user", target: "browser", headers: [{ id: "h1", key: "Accept", value: "application/vnd.github+json", enabled: true }], body: "" },
];

function loadSaved(): SavedRequest[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SAVED;
  } catch {
    return DEFAULT_SAVED;
  }
}
const newId = () => Math.random().toString(36).slice(2, 9);

export const ApiClientApp: React.FC = () => {
  const wm = useWm();
  const creds = useSubscriptionRef(Effect.map(SettingsService, (s) => s.credsRef), DEFAULT_CREDENTIALS);
  const ports = useVm((s) => s.detectedPorts);

  const [saved, setSaved] = useState(loadSaved);
  const [pane, setPane] = useState<"list" | "detail">("detail");
  const [method, setMethod] = useState<HttpMethod>("GET");
  const [url, setUrl] = useState(DEFAULT_SAVED[0]!.url);
  const [target, setTarget] = useState<"vm" | "browser">("browser");
  const [headers, setHeaders] = useState<readonly KvPair[]>([{ id: "h1", key: "Accept", value: "application/json", enabled: true }]);
  const [token, setToken] = useState("");
  const [body, setBody] = useState("");
  const [part, setPart] = useState<"headers" | "body" | "auth">("headers");
  const [view, setView] = useState<"pretty" | "raw" | "headers" | "page">("pretty");
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<HttpResponse | null>(null);
  const [error, setError] = useState("");

  const load = (r: Pick<SavedRequest, "method" | "url" | "target" | "headers" | "body">) => {
    setMethod(r.method);
    setUrl(r.url);
    setTarget(r.target);
    setHeaders(r.headers);
    setBody(r.body);
    setResponse(null);
    setError("");
    setPane("detail");
  };

  // "Requêtes web" opened from the network journal.
  useEffect(() => {
    const draft = wm.apiClientDraft;
    if (!draft) return;
    const m = draft.method.toUpperCase() as HttpMethod;
    load({
      method: METHODS.includes(m) ? m : "GET", url: draft.url, target: draft.target, body: draft.body ?? "",
      headers: draft.headers.map(([key, value], i) => ({ id: `draft-${draft.id}-${i}`, key, value, enabled: true })),
    });
    wmStore.clearApiClientDraft(draft.id);
  }, [wm.apiClientDraft]);

  const persist = (next: SavedRequest[]) => {
    setSaved(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* full or private */ }
  };
  const keep = async () => {
    const name = await askText({ title: "Enregistrer la requête", action: "Enregistrer", value: url.replace(/^https?:\/\//, "").slice(0, 48) });
    if (name) persist([{ id: newId(), name, method, url: url.trim(), target, headers, body }, ...saved]);
  };

  const canHaveBody = method !== "GET" && method !== "HEAD";
  const headerMap = () => {
    const out: Record<string, string> = {};
    for (const h of headers) if (h.enabled && h.key.trim()) out[h.key.trim()] = h.value;
    if (token.trim() && !out.Authorization) out.Authorization = `Bearer ${token.trim()}`;
    return out;
  };
  const send = async () => {
    if (!url.trim() || loading) return;
    setLoading(true);
    setError("");
    try {
      setResponse(await sendHttp({ method, url: url.trim(), target, headers: headerMap(), body: canHaveBody ? body : "" }, "api-client"));
    } catch (e) {
      setResponse(null);
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };
  const curl = () => [
    `curl -X ${method}`,
    ...Object.entries(headerMap()).map(([k, v]) => `-H ${sq(`${k}: ${v}`)}`),
    ...(canHaveBody && body.trim() ? [`--data-raw ${sq(body)}`] : []),
    sq(url.trim()),
  ].join(" ");
  const edit = (id: string, patch: Partial<KvPair>) => setHeaders((all) => all.map((h) => (h.id === id ? { ...h, ...patch } : h)));

  const isPage = response?.contentType.includes("html");
  const shownView = view === "page" && !isPage ? "pretty" : view;

  return (
    <div className="tl hz-app">
      <div className="tl-panes" data-pane={pane}>
        <div className="tl-pane">
          <div className="tl-bar">
            <h2 className="tl-grow">Requêtes</h2>
            <button type="button" className="hz-btn tl-narrow" onClick={() => setPane("detail")}>Fermer</button>
          </div>
          <div className="tl-scroll">
            {ports.length > 0 && (
              <>
                <h3 className="tl-small px-3 pt-3">Serveurs actifs</h3>
                <ul className="tl-list">
                  {ports.map((p) => (
                    <li key={p.port}><button type="button" className="tl-item" onClick={() => load({ method: "GET", url: `http://127.0.0.1:${p.port}/`, target: "vm", headers: [], body: "" })}><strong>Port {p.port}</strong></button></li>
                  ))}
                </ul>
                <h3 className="tl-small px-3 pt-4">Enregistrées</h3>
              </>
            )}
            <ul className="tl-list">
              {saved.map((r) => (
                <li key={r.id}>
                  <button type="button" className="tl-item" onClick={() => load(r)}><strong>{r.name}</strong><span title={r.url}>{r.method} {r.url.replace(/^https?:\/\//, "")}</span></button>
                  <IconButton label={`Supprimer ${r.name}`} icon={Trash2} onClick={() => void askConfirm({ title: `Supprimer « ${r.name} » ?`, action: "Supprimer", danger: true }).then((ok) => { if (ok) persist(saved.filter((x) => x.id !== r.id)); })} />
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="tl-pane">
          <form className="tl-bar @max-[520px]/tl:flex-wrap" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <IconButton className="tl-back" label="Requêtes enregistrées" icon={List} onClick={() => setPane("list")} />
            <select className="tl-field tl-mono !w-28 shrink-0" aria-label="Méthode" value={method} onChange={(e) => { const m = e.target.value as HttpMethod; setMethod(m); if (m !== "GET" && m !== "HEAD") setPart("body"); }}>
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <input className="tl-field tl-mono flex-1 @max-[520px]/tl:order-1 @max-[520px]/tl:basis-full" aria-label="Adresse" inputMode="url" autoCapitalize="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
            <button className="hz-btn hz-btn-primary @max-[520px]/tl:ml-auto" disabled={loading || !url.trim()} aria-label="Envoyer">{loading ? <Loader2 size={15} className="tl-spin" /> : <Send size={15} />}<span className="tl-wide">Envoyer</span></button>
          </form>
          <div className="tl-scroll" onKeyDown={onRunKey(() => void send())}>
            <div className="tl-page !max-w-none">
              <section className="tl-section">
                <div className="tl-between">
                  <Tabs
                    label="Requête" value={part} onChange={setPart}
                    tabs={[{ id: "headers", label: "En-têtes", count: headers.filter((h) => h.enabled && h.key).length }, { id: "body", label: "Contenu" }, { id: "auth", label: "Accès" }]}
                  />
                  <div className="tl-actions">
                    {!isLocal(url) && (
                      <label className="tl-row" title="Un navigateur refuse certains sites (règle CORS) ; la machine Linux, non.">
                        <span className="tl-small">Depuis</span>
                        <select className="tl-field" data-auto value={target} onChange={(e) => setTarget(e.target.value as "vm" | "browser")}><option value="browser">ce navigateur</option><option value="vm">la machine Linux</option></select>
                      </label>
                    )}
                    <CopyButton text={curl} title="Copier en commande curl" />
                    <IconButton label="Enregistrer la requête" icon={BookmarkPlus} onClick={() => void keep()} />
                  </div>
                </div>
                {part === "headers" && (
                  <div className="tl-form !gap-2">
                    {headers.map((h) => (
                      <div key={h.id} className="tl-row !gap-1.5">
                        <input type="checkbox" className="size-4 shrink-0" aria-label={`Envoyer ${h.key || "cet en-tête"}`} checked={h.enabled} onChange={(e) => edit(h.id, { enabled: e.target.checked })} />
                        <input className="tl-field tl-mono" aria-label="Nom de l’en-tête" placeholder="Nom" spellCheck={false} autoCapitalize="off" value={h.key} onChange={(e) => edit(h.id, { key: e.target.value })} />
                        <input className="tl-field tl-mono" aria-label="Valeur de l’en-tête" placeholder="Valeur" spellCheck={false} autoCapitalize="off" value={h.value} onChange={(e) => edit(h.id, { value: e.target.value })} />
                        <IconButton label="Retirer l’en-tête" icon={Trash2} onClick={() => setHeaders((all) => all.filter((x) => x.id !== h.id))} />
                      </div>
                    ))}
                    <button type="button" className="hz-btn justify-self-start" onClick={() => setHeaders((all) => [...all, { id: newId(), key: "", value: "", enabled: true }])}><Plus size={15} />Ajouter un en-tête</button>
                  </div>
                )}
                {part === "body" && (canHaveBody
                  ? <textarea className="tl-field tl-mono" rows={7} aria-label="Contenu envoyé" spellCheck={false} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'{ "titre": "Bonjour" }'} />
                  : <p className="tl-muted">Une requête {method} n’envoie pas de contenu. Choisissez POST pour en envoyer.</p>)}
                {part === "auth" && (
                  <div className="tl-form">
                    <label className="tl-label">Jeton d’accès<input className="tl-field tl-mono" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Collez le jeton du service" /></label>
                    <p className="tl-small">Envoyé dans l’en-tête <code>Authorization: Bearer</code>. Il n’est pas enregistré.</p>
                    {creds.githubToken && <button type="button" className="hz-btn justify-self-start" onClick={() => setToken(creds.githubToken)}>Utiliser mon jeton GitHub</button>}
                  </div>
                )}
              </section>

              <section className="tl-section border-t border-(--hz-line) pt-4" aria-live="polite">
                {error ? <Note tone="bad">{error}</Note> : !response ? (
                  <Empty icon={Send} title="Prêt à envoyer">La réponse du serveur s’affichera ici.</Empty>
                ) : (
                  <>
                    <div className="tl-between">
                      <p className="tl-num"><strong className={statusTone(response.status)}>{response.status} {response.statusText}</strong><span className="tl-dim"> en {response.durationMs} ms, {formatBytes(response.sizeBytes)}</span></p>
                      <CopyButton text={response.body} title="Copier la réponse" />
                    </div>
                    <Tabs
                      label="Réponse" value={shownView} onChange={setView}
                      tabs={[{ id: "pretty", label: "Lisible" }, { id: "raw", label: "Brut" }, { id: "headers", label: "En-têtes", count: response.headers.length }, ...(isPage ? [{ id: "page" as const, label: "Page" }] : [])]}
                    />
                    {shownView === "headers" ? <Pairs pairs={response.headers} />
                      : shownView === "page" ? <iframe title="Page reçue" sandbox="" srcDoc={response.body} className="h-96 w-full rounded-lg border border-(--hz-line) bg-white" />
                      : <pre className="tl-out">{(shownView === "raw" ? response.body : pretty(response.body)) || "Réponse vide."}</pre>}
                  </>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const Pairs: React.FC<{ pairs: readonly (readonly [string, string])[] }> = ({ pairs }) =>
  pairs.length === 0 ? <p className="tl-muted">Aucun en-tête.</p> : (
    <dl className="tl-lines tl-mono select-text text-[length:var(--hz-text-s)]">
      {pairs.map(([k, v], i) => (
        <div key={i} className="grid grid-cols-[minmax(110px,0.35fr)_minmax(0,1fr)] gap-3 border-b border-(--hz-line) py-1.5"><dt className="tl-dim break-words">{k}</dt><dd className="break-words">{v}</dd></div>
      ))}
    </dl>
  );
