import { RefreshCw } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { contrast, cronNext, decodeJwtPart, diffLines, fromBase64, hexToRgb, readDate, rgbToHsl, toBase64 } from "./shared/dev-tools.ts";
import { Back, CopyButton, errorText, Note } from "./shared/tool.tsx";

const Area: React.FC<{ label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }> = ({ label, value, onChange, rows = 7, placeholder }) => (
  <label className="tl-label">{label}<textarea className="tl-field tl-mono" rows={rows} spellCheck={false} autoCapitalize="off" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></label>
);
/** A result and its copy button. */
const Out: React.FC<{ label: string; text: string }> = ({ label, text }) => (
  <section className="tl-section !gap-1"><div className="tl-between min-h-9"><h3>{label}</h3><CopyButton text={text} title={`Copier : ${label}`} /></div><pre className="tl-out max-h-[420px]">{text || " "}</pre></section>
);
const Lines: React.FC<{ rows: readonly (readonly [string, string])[] }> = ({ rows }) => (
  <dl className="tl-lines">
    {rows.map(([k, v]) => (
      <div key={k} className="flex min-h-11 items-center gap-3 border-b border-(--hz-line) py-1"><dt className="tl-muted w-28 shrink-0">{k}</dt><dd className="tl-mono tl-grow break-all select-text">{v}</dd><CopyButton text={v} title={`Copier : ${k}`} /></div>
    ))}
  </dl>
);

const Json: React.FC = () => {
  const [text, setText] = useState('{"nom":"Carnet","pages":3,"tags":["voyage","photos"]}');
  const [compact, setCompact] = useState(false);
  const result = useMemo(() => {
    if (!text.trim()) return { out: "", error: "" };
    try { return { out: JSON.stringify(JSON.parse(text), null, compact ? 0 : 2), error: "" }; } catch (e) { return { out: "", error: errorText(e) }; }
  }, [text, compact]);
  return (
    <>
      <Area label="Texte JSON" value={text} onChange={setText} />
      <label className="tl-check"><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} />Sur une seule ligne</label>
      {result.error ? <Note tone="bad">Ce JSON n’est pas valide.<details><summary>Détail</summary>{result.error}</details></Note> : <Out label="Résultat" text={result.out} />}
    </>
  );
};

const Compare: React.FC = () => {
  const [a, setA] = useState("Pain\nBeurre\nConfiture");
  const [b, setB] = useState("Pain\nLait\nBeurre");
  const lines = useMemo(() => diffLines(a, b), [a, b]);
  const added = lines.filter((l) => l.type === "add").length;
  const removed = lines.filter((l) => l.type === "del").length;
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-3"><Area label="Avant" value={a} onChange={setA} /><Area label="Après" value={b} onChange={setB} /></div>
      <section className="tl-section" aria-live="polite">
        <h3>{added || removed ? `${added} ajout${added > 1 ? "s" : ""}, ${removed} retrait${removed > 1 ? "s" : ""}` : "Les deux textes sont identiques"}</h3>
        <pre className="tl-out max-h-[420px]">
          {lines.map((l, i) => <div key={i} className={l.type === "add" ? "bg-[color-mix(in_srgb,var(--hz-ok)_14%,transparent)] tl-ok" : l.type === "del" ? "bg-(--hz-danger-soft) tl-bad" : "tl-dim"}>{l.type === "add" ? "+ " : l.type === "del" ? "− " : "  "}{l.text}</div>)}
        </pre>
      </section>
    </>
  );
};

const Regexp: React.FC = () => {
  const [pattern, setPattern] = useState("(\\d{2})/(\\d{2})/(\\d{4})");
  const [flags, setFlags] = useState("g");
  const [sample, setSample] = useState("Départ le 14/07/2026, retour le 02/08/2026.");
  const found = useMemo(() => {
    try {
      const list = pattern ? [...sample.matchAll(new RegExp(pattern, flags.includes("g") ? flags : flags + "g"))].slice(0, 200) : [];
      return { list: flags.includes("g") ? list : list.slice(0, 1), error: "" };
    } catch (e) { return { list: [], error: errorText(e) }; }
  }, [pattern, flags, sample]);
  const FLAGS = [["g", "Toutes les correspondances"], ["i", "Ignorer les majuscules"], ["m", "^ et $ à chaque ligne"], ["s", "Le point prend les retours à la ligne"]] as const;
  const parts: React.ReactNode[] = [];
  let at = 0;
  found.list.forEach((m, i) => { parts.push(sample.slice(at, m.index), <mark key={i} className="rounded-sm bg-(--hz-soft) text-(--hz-accent)">{m[0]}</mark>); at = m.index + m[0].length; });
  parts.push(sample.slice(at));
  return (
    <>
      <label className="tl-label">Expression régulière<input className="tl-field tl-mono" spellCheck={false} autoCapitalize="off" value={pattern} onChange={(e) => setPattern(e.target.value)} /></label>
      <div className="flex flex-wrap gap-x-5">{FLAGS.map(([f, label]) => <label key={f} className="tl-check" title={`Option ${f}`}><input type="checkbox" checked={flags.includes(f)} onChange={(e) => setFlags(e.target.checked ? flags + f : flags.replace(f, ""))} />{label}</label>)}</div>
      <Area label="Texte à essayer" value={sample} onChange={setSample} rows={4} />
      {found.error ? <Note tone="bad">Cette expression n’est pas valide.<details><summary>Détail</summary>{found.error}</details></Note> : (
        <section className="tl-section" aria-live="polite">
          <h3>{found.list.length === 0 ? "Aucune correspondance" : found.list.length === 1 ? "1 correspondance" : `${found.list.length} correspondances`}</h3>
          <pre className="tl-out">{parts}</pre>
          <ul className="tl-list">{found.list.map((m, i) => <li key={i} className="min-h-9 gap-3"><code className="tl-grow">{m[0] || "(vide)"}</code>{m.length > 1 && <span className="tl-small">groupes : {m.slice(1).map((g) => g ?? "aucun").join(", ")}</span>}</li>)}</ul>
        </section>
      )}
    </>
  );
};

const Dates: React.FC = () => {
  const [text, setText] = useState(() => String(Math.floor(Date.now() / 1000)));
  const d = readDate(text);
  return (
    <>
      <label className="tl-label">Date, ou nombre de secondes depuis 1970
        <span className="tl-row"><input className="tl-field tl-mono" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} placeholder="2026-07-14 09:30" /><button type="button" className="hz-btn" onClick={() => setText(String(Math.floor(Date.now() / 1000)))}>Maintenant</button></span>
      </label>
      {d ? <Lines rows={[["Chez vous", d.toLocaleString("fr", { dateStyle: "full", timeStyle: "medium" })], ["UTC", d.toLocaleString("fr", { dateStyle: "full", timeStyle: "medium", timeZone: "UTC" })], ["ISO 8601", d.toISOString()], ["Secondes", String(Math.floor(d.getTime() / 1000))], ["Millisecondes", String(d.getTime())]]} />
        : <Note tone="warn">Écrivez une date comme 2026-07-14 09:30, ou un nombre.</Note>}
    </>
  );
};

const CRON = [["Toutes les 5 minutes", "*/5 * * * *"], ["Chaque heure", "0 * * * *"], ["Chaque jour à 9 h", "0 9 * * *"], ["En semaine à 8 h 30", "30 8 * * 1-5"], ["Le dimanche à minuit", "0 0 * * 0"]] as const;
const Cron: React.FC = () => {
  const [expr, setExpr] = useState("30 8 * * 1-5");
  const next = useMemo(() => cronNext(expr, 5), [expr]);
  return (
    <>
      <label className="tl-label">Horaire cron : minute, heure, jour du mois, mois, jour de la semaine<span className="tl-row"><input className="tl-field tl-mono" spellCheck={false} value={expr} onChange={(e) => setExpr(e.target.value)} /><CopyButton text={expr} title="Copier l’horaire" /></span></label>
      <div className="tl-actions">{CRON.map(([label, e]) => <button key={e} type="button" className="hz-btn" aria-pressed={expr === e} title={e} onClick={() => setExpr(e)}>{label}</button>)}</div>
      {!next ? <Note tone="bad">Il faut cinq champs valides séparés par des espaces.</Note> : next.length === 0 ? <Note tone="warn">Cet horaire ne tombe jamais dans les cinq ans qui viennent.</Note> : (
        <section className="tl-section"><h3>Prochaines fois</h3><ol className="tl-list tl-lines">{next.map((d) => <li key={d.getTime()} className="min-h-9">{d.toLocaleString("fr", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</li>)}</ol></section>
      )}
    </>
  );
};

const Color: React.FC = () => {
  const [hex, setHex] = useState("#3f7389");
  const rgb = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(...rgb);
  const light = contrast(rgb, true);
  const dark = contrast(rgb, false);
  const verdict = (c: number) => `${c.toFixed(1).replace(".", ",")} : ${c >= 4.5 ? "lisible" : c >= 3 ? "lisible en grand" : "peu lisible"}`;
  return (
    <>
      <div className="tl-row"><input type="color" aria-label="Choisir une couleur" value={/^#[\da-f]{6}$/i.test(hex) ? hex : "#000000"} onChange={(e) => setHex(e.target.value)} /><input className="tl-field tl-mono" aria-label="Code de la couleur" spellCheck={false} maxLength={7} value={hex} onChange={(e) => setHex(e.target.value)} /></div>
      <div className="grid grid-cols-2 overflow-hidden rounded-xl text-center" style={{ background: `rgb(${rgb.join(",")})` }}>
        <div className="px-3 py-6 text-white"><strong>Texte blanc</strong><p>{verdict(light)}</p></div><div className="px-3 py-6 text-black"><strong>Texte noir</strong><p>{verdict(dark)}</p></div>
      </div>
      <Lines rows={[["HEX", hex.toUpperCase()], ["RVB", `rgb(${rgb.join(", ")})`], ["TSL", `hsl(${h}, ${s}%, ${l}%)`]]} />
    </>
  );
};

const Encode: React.FC = () => {
  const [plain, setPlain] = useState("Bonjour à tous");
  const [b64, setB64] = useState(() => toBase64("Bonjour à tous"));
  const bad = b64.trim() !== "" && fromBase64(b64) === null;
  return (
    <>
      <Area label="Texte" rows={4} value={plain} onChange={(v) => { setPlain(v); setB64(toBase64(v)); }} />
      <Area label="Base64" rows={4} value={b64} onChange={(v) => { setB64(v); const t = fromBase64(v); if (t !== null) setPlain(t); }} />
      {bad && <Note tone="warn">Ce Base64 est incomplet, ou il ne contient pas de texte.</Note>}
      <Lines rows={[["Base64", b64], ["Adresse web", encodeURIComponent(plain)]]} />
    </>
  );
};

const Jwt: React.FC = () => {
  const [token, setToken] = useState("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJuYW1lIjoiQ2FtaWxsZSIsImlhdCI6MTczMDAwMDAwMCwiZXhwIjoxNzMwMDAzNjAwfQ.signature");
  const r = useMemo(() => {
    try {
      const [head, body] = token.trim().split(".");
      return { head: decodeJwtPart(head!), body: decodeJwtPart(body!) as Record<string, unknown> };
    } catch { return null; }
  }, [token]);
  const exp = typeof r?.body?.exp === "number" ? new Date(r.body.exp * 1000) : null;
  return (
    <>
      <Area label="Jeton JWT" rows={4} value={token} onChange={setToken} />
      {!r ? <Note tone="bad">Ce n’est pas un jeton JWT : il a trois parties séparées par des points.</Note> : (
        <>
          {exp && <Note tone={exp.getTime() < Date.now() ? "warn" : "ok"}>{exp.getTime() < Date.now() ? "Expiré depuis le " : "Valable jusqu’au "}{exp.toLocaleString("fr", { dateStyle: "long", timeStyle: "short" })}.</Note>}
          <Out label="Contenu" text={JSON.stringify(r.body, null, 2)} />
          <Out label="En-tête" text={JSON.stringify(r.head, null, 2)} />
          <p className="tl-small">Le jeton reste dans ce navigateur. Sa signature n’est pas vérifiée.</p>
        </>
      )}
    </>
  );
};

const makeIds = () => Array.from({ length: 5 }, () => crypto.randomUUID());
const Ids: React.FC = () => {
  const [ids, setIds] = useState(makeIds);
  const [text, setText] = useState("Bonjour");
  const [hashes, setHashes] = useState<readonly (readonly [string, string])[]>([]);
  useEffect(() => {
    let live = true;
    const bytes = new TextEncoder().encode(text);
    void Promise.all((["SHA-256", "SHA-512", "SHA-1"] as const).map(async (algo) => [algo, Array.from(new Uint8Array(await crypto.subtle.digest(algo, bytes)), (b) => b.toString(16).padStart(2, "0")).join("")] as const)).then((h) => { if (live) setHashes(h); });
    return () => { live = false; };
  }, [text]);
  return (
    <>
      <section className="tl-section">
        <div className="tl-between"><h3>Identifiants uniques (UUID v4)</h3><button type="button" className="hz-btn" onClick={() => setIds(makeIds())}><RefreshCw size={15} />En créer d’autres</button></div>
        <ul className="tl-list tl-lines">{ids.map((id) => <li key={id}><code className="tl-grow select-all">{id}</code><CopyButton text={id} title="Copier l’identifiant" /></li>)}</ul>
      </section>
      <section className="tl-section"><h3>Empreinte d’un texte</h3><Area label="Texte" rows={2} value={text} onChange={setText} /><Lines rows={hashes} /></section>
    </>
  );
};

const TOOLS = [
  { id: "json", label: "JSON", about: "Vérifier et mettre en forme", view: Json },
  { id: "diff", label: "Comparer deux textes", about: "Voir ce qui a changé", view: Compare },
  { id: "regex", label: "Expressions régulières", about: "Essayer une recherche", view: Regexp },
  { id: "dates", label: "Dates", about: "Convertir dates et heures Unix", view: Dates },
  { id: "cron", label: "Horaires cron", about: "Voir les prochaines fois", view: Cron },
  { id: "color", label: "Couleurs", about: "Convertir, vérifier le contraste", view: Color },
  { id: "base64", label: "Encoder du texte", about: "Base64 et adresses web", view: Encode },
  { id: "jwt", label: "Jeton JWT", about: "Lire ce qu’il contient", view: Jwt },
  { id: "crypto", label: "Identifiants et empreintes", about: "UUID, SHA-256, SHA-512", view: Ids },
] as const;

export const DevUtilitiesApp: React.FC = () => {
  const [id, setId] = useState<(typeof TOOLS)[number]["id"]>("json");
  const [pane, setPane] = useState<"list" | "detail">("list");
  const tool = TOOLS.find((t) => t.id === id)!;
  return (
    <div className="tl hz-app">
      <div className="tl-panes" data-pane={pane}>
        <nav className="tl-pane" aria-label="Outils">
          <ul className="tl-scroll tl-list">{TOOLS.map((t) => <li key={t.id}><button type="button" className="tl-item" aria-current={t.id === id} onClick={() => { setId(t.id); setPane("detail"); }}><strong>{t.label}</strong><span>{t.about}</span></button></li>)}</ul>
        </nav>
        <div className="tl-pane">
          <div className="tl-scroll">
            {/* Kept mounted, so that what was typed is still there when coming back. */}
            {TOOLS.map((t) => (
              <div key={t.id} hidden={t.id !== id}>
                <div className="tl-page !gap-4"><div className="tl-row"><Back label="Tous les outils" onClick={() => setPane("list")} /><h2>{t.label}</h2></div><t.view /></div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <span className="sr-only" aria-live="polite">{tool.label}</span>
    </div>
  );
};
