import { Effect } from "effect";
import { ArrowLeft, Database, Download, FileCode2, Play, Plus, RefreshCw, Table2 } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { appRuntime, VmService } from "../../core/runtime.ts";
import { askConfirm } from "../horizon/ask.ts";
import { Tool } from "../horizon/Tool.tsx";

interface TableMeta {
  readonly name: string;
  readonly rows: number;
  readonly columns: readonly { name: string; type: string }[];
}

interface QueryResult {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (string | number | null)[])[];
  readonly rowCount: number;
  readonly durationMs: number;
}

const DEFAULT_DB = "/home/user/workspace/demo.db";

const SAMPLE_SQL = `
CREATE TABLE IF NOT EXISTS livres (id INTEGER PRIMARY KEY, titre TEXT NOT NULL, auteur TEXT NOT NULL, annee INTEGER);
CREATE TABLE IF NOT EXISTS prets (id INTEGER PRIMARY KEY, livre_id INTEGER NOT NULL REFERENCES livres(id), a_qui TEXT NOT NULL, rendu INTEGER DEFAULT 0);
INSERT OR IGNORE INTO livres VALUES
  (1, 'Le Petit Prince', 'Antoine de Saint-Exupéry', 1943),
  (2, 'Les Misérables', 'Victor Hugo', 1862),
  (3, 'L''Étranger', 'Albert Camus', 1942),
  (4, 'Vingt mille lieues sous les mers', 'Jules Verne', 1870);
INSERT OR IGNORE INTO prets VALUES (1, 2, 'Camille', 1), (2, 4, 'Sacha', 0);
`;
const FIRST_QUERY = "SELECT * FROM livres ORDER BY annee;";
const NEW_TABLE = "CREATE TABLE taches (\n  id INTEGER PRIMARY KEY,\n  titre TEXT NOT NULL,\n  fait INTEGER DEFAULT 0\n);\nINSERT INTO taches (titre) VALUES ('Ma première tâche');\nSELECT * FROM taches;";
const DESTRUCTIVE = /\b(drop|delete|truncate)\b/i;

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export const DatabaseStudioApp: React.FC = () => {
  const [dbPath, setDbPath] = useState(DEFAULT_DB);
  const [discoveredDbs, setDiscoveredDbs] = useState<string[]>([]);
  const [tables, setTables] = useState<TableMeta[]>([]);
  const [sql, setSql] = useState("");
  /** On a narrow screen, the tables and the query take turns. */
  const [showQuery, setShowQuery] = useState(false);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const discoverDbs = useCallback(async () => {
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(VmService, (vm) =>
          vm.execShell(
            `find /home/user -maxdepth 4 \\( -name '*.db' -o -name '*.sqlite' -o -name '*.sqlite3' \\) 2>/dev/null | head -n 30`
          )
        )
      )
    );
    if (res._tag === "Right") {
      setDiscoveredDbs(res.right.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
    }
  }, []);

  const inspectSchema = useCallback(async (path = dbPath) => {
    const py = `
import json, os, sqlite3, sys
p = sys.argv[1]
if not os.path.exists(p):
  print(json.dumps({"exists": False, "tables": []}))
  sys.exit(0)
con = sqlite3.connect(p)
cur = con.cursor()
tbls = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").fetchall()]
out = []
for t in tbls:
  cols = [{"name": c[1], "type": c[2] or "ANY"} for c in cur.execute(f'PRAGMA table_info("{t}")').fetchall()]
  cnt = cur.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
  out.append({"name": t, "rows": cnt, "columns": cols})
print(json.dumps({"exists": True, "tables": out}))
`;
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(VmService, (vm) =>
          vm.execShell(`python3 -c ${sq(py)} ${sq(path)}`)
        )
      )
    );
    if (res._tag === "Right" && res.right.exitCode === 0) {
      try {
        const parsed = JSON.parse(res.right.stdout.trim()) as { tables?: TableMeta[] };
        setTables(parsed.tables ?? []);
      } catch {
        setTables([]);
      }
    }
  }, [dbPath]);

  const executeSql = useCallback(async (queryText = sql, path = dbPath) => {
    if (DESTRUCTIVE.test(queryText) && !(await askConfirm({ title: "Supprimer des données ?", text: "Cette requête efface des données. C’est définitif.", action: "Exécuter", danger: true }))) return;
    setShowQuery(true);
    setRunning(true);
    setError(null);
    const t0 = performance.now();
    const py = `
import json, os, sqlite3, sys
p = sys.argv[1]
q = sys.stdin.read().strip()
os.makedirs(os.path.dirname(p) or ".", exist_ok=True)
con = sqlite3.connect(p)
cur = con.cursor()
try:
  buf, cols, rows, changed = "", [], [], 0
  for part in (q + ";").split(";"):
    buf += part + ";"
    if not sqlite3.complete_statement(buf):
      continue
    if buf.strip(" ;\\n\\t\\r"):
      cur.execute(buf)
      if cur.description:
        cols = [d[0] for d in cur.description]
        rows = [list(r) for r in cur.fetchmany(500)]
      elif cur.rowcount > 0:
        changed += cur.rowcount
    buf = ""
  if buf.strip(" ;\\n\\t\\r"):
    raise ValueError("Requête incomplète : un guillemet ou une parenthèse reste ouvert.")
  con.commit()
  print(json.dumps({"columns": cols, "rows": rows, "rowCount": len(rows) if cols else changed}, default=str))
except Exception as e:
  print(json.dumps({"error": str(e)}))
  sys.exit(1)
`;
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(VmService, (vm) =>
          vm.exec("/bin/sh", ["-c", `python3 -c ${sq(py)} ${sq(path)}`], { input: queryText })
        )
      )
    );
    setRunning(false);

    if (res._tag === "Left") {
      setError(String(res.left));
      return;
    }

    const durationMs = Math.round(performance.now() - t0);
    try {
      const parsed = JSON.parse(res.right.stdout.trim()) as {
        columns?: string[];
        rows?: (string | number | null)[][];
        rowCount?: number;
        error?: string;
      };
      if (parsed.error) {
        setError(parsed.error);
        setResult(null);
      } else {
        setResult({
          columns: parsed.columns ?? [],
          rows: parsed.rows ?? [],
          rowCount: parsed.rowCount ?? 0,
          durationMs,
        });
        await inspectSchema(path);
        await discoverDbs();
        appRuntime.runFork(Effect.flatMap(VmService, (v) => v.syncDisk()));
      }
    } catch {
      setError(res.right.stderr || res.right.stdout || "La requête n’a pas pu s’exécuter.");
    }
  }, [sql, dbPath, inspectSchema, discoverDbs]);

  const openSample = async () => {
    setDbPath(DEFAULT_DB);
    await executeSql(SAMPLE_SQL, DEFAULT_DB);
    setSql(FIRST_QUERY);
    await executeSql(FIRST_QUERY, DEFAULT_DB);
  };
  const showTable = (name: string) => {
    const q = `SELECT * FROM "${name}" LIMIT 100;`;
    setSql(q);
    void executeSql(q, dbPath);
  };
  const openDb = (path: string) => {
    setDbPath(path);
    setResult(null);
    setError(null);
    void inspectSchema(path);
  };

  useEffect(() => {
    void discoverDbs();
    void inspectSchema(dbPath);
  }, []);

  const exportCsv = () => {
    if (!result) return;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      result.columns.map(esc).join(","),
      ...result.rows.map((r) => r.map(esc).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "resultat.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="@container h-full w-full hz-app text-zinc-200">
      <div className="flex h-full">
        <aside className={`${showQuery ? "hidden" : "flex"} w-full shrink-0 flex-col gap-4 overflow-y-auto p-3 @2xl:flex @2xl:w-64 @2xl:border-r @2xl:border-white/10`}>
          <div className="flex items-center gap-1">
            <input
              aria-label="Fichier de la base"
              value={dbPath}
              onChange={(e) => setDbPath(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && openDb(dbPath)}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="h-9 min-w-0 flex-1 rounded-lg border border-white/15 bg-(--hz-app-well) px-2.5 font-mono text-xs outline-none focus:border-(--hz-accent) pointer-coarse:h-11"
            />
            <Tool label="Actualiser" press={() => { void discoverDbs(); void inspectSchema(dbPath); }}><RefreshCw /></Tool>
          </div>
          {discoveredDbs.length > 1 && (
            <section>
              <h3 className="px-2.5 pb-1 text-xs text-zinc-400">Vos bases</h3>
              {discoveredDbs.map((p) => (
                <button key={p} type="button" title={p} aria-current={dbPath === p || undefined} onClick={() => openDb(p)} className="flex min-h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[13px] hover:bg-white/6 aria-[current]:bg-white/12 pointer-coarse:min-h-11">
                  <Database className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">{p.split("/").pop()}</span>
                </button>
              ))}
            </section>
          )}
          {tables.length > 0 ? (
            <section>
              <h3 className="px-2.5 pb-1 text-xs text-zinc-400">Tables</h3>
              {tables.map((t) => (
                <button key={t.name} type="button" title={t.columns.map((c) => `${c.name} (${c.type})`).join(", ")} onClick={() => showTable(t.name)} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/6">
                  <Table2 className="h-4 w-4 shrink-0 text-(--hz-accent)" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] pointer-coarse:text-[15px]">{t.name}</span>
                    <span className="block truncate text-xs text-zinc-400">{t.columns.map((c) => c.name).join(", ")}</span>
                  </span>
                  <span className="text-xs text-zinc-400 tabular-nums">{t.rows}</span>
                </button>
              ))}
            </section>
          ) : (
            <div className="space-y-3 px-1">
              <p className="text-[13px] leading-relaxed text-zinc-300">Une base range des données dans des tables, comme un tableur. Cette base est vide.</p>
              <button type="button" onClick={() => void openSample()} disabled={running} className="hz-btn hz-btn-primary w-full">Ouvrir un exemple</button>
            </div>
          )}
          <button type="button" onClick={() => { setSql(NEW_TABLE); setShowQuery(true); }} className="hz-btn w-full"><Plus size={16} /> Nouvelle table</button>
        </aside>

        <div className={`${showQuery ? "flex" : "hidden"} min-w-0 flex-1 flex-col @2xl:flex`}>
          <div className="shrink-0 border-b border-white/10 p-3">
            <textarea
              aria-label="Requête SQL"
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void executeSql();
                }
              }}
              rows={5}
              placeholder="Écrivez une requête SQL, ou touchez une table pour la voir."
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-full resize-none rounded-lg border border-white/15 bg-(--hz-app-well) p-3 font-mono text-[13px] leading-relaxed outline-none focus:border-(--hz-accent) select-text"
            />
            <div className="mt-2 flex items-center gap-2">
              <span className="@2xl:hidden"><Tool label="Retour aux tables" press={() => setShowQuery(false)}><ArrowLeft /></Tool></span>
              <button type="button" disabled={running || !sql.trim()} title="⌘ Entrée" onClick={() => void executeSql()} className="hz-btn hz-btn-primary">
                <Play size={15} /> {running ? "En cours…" : "Exécuter"}
              </button>
              <span className="ml-auto truncate text-xs text-zinc-400" role="status" title={result ? `${result.durationMs} ms` : undefined}>
                {result && !error ? (result.columns.length ? `${result.rowCount} ligne${result.rowCount > 1 ? "s" : ""}` : result.rowCount ? `${result.rowCount} ligne${result.rowCount > 1 ? "s" : ""} modifiée${result.rowCount > 1 ? "s" : ""}` : "Terminé") : ""}
              </span>
              {result && result.rows.length > 0 && (
                <>
                  <Tool label="Copier en JSON" press={() => { void navigator.clipboard.writeText(JSON.stringify(result.rows.map((r) => Object.fromEntries(result.columns.map((c, i) => [c, r[i]]))), null, 2)).then(() => setCopied(true)); setTimeout(() => setCopied(false), 1200); }} on={copied}><FileCode2 /></Tool>
                  <Tool label="Télécharger pour un tableur" hint="CSV" press={exportCsv}><Download /></Tool>
                </>
              )}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto bg-(--hz-app-well)">
            {error && (
              <p role="alert" className="m-3 rounded-lg border border-(--hz-danger)/40 bg-(--hz-danger)/10 p-3 text-[13px] text-zinc-100">
                {error}
              </p>
            )}
            {result && result.columns.length > 0 && !error && (
              <table className="min-w-full border-collapse text-left text-[13px] select-text">
                <thead>
                  <tr>
                    {result.columns.map((c, i) => (
                      <th key={i} className="sticky top-0 border-b border-white/15 bg-(--hz-app-pop) px-3 py-2 font-medium whitespace-nowrap text-zinc-300">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, i) => (
                    <tr key={i} className="border-b border-white/6 hover:bg-white/4">
                      {row.map((cell, j) => (
                        <td key={j} title={cell === null ? undefined : String(cell)} className={`max-w-xs truncate px-3 py-2 ${typeof cell === "number" ? "tabular-nums" : ""}`}>
                          {cell === null ? <span className="text-zinc-400">vide</span> : String(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
