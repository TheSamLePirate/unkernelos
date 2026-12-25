import { Effect } from "effect";
import { Check, Download, ExternalLink, Loader2, Play, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  highlight,
  lineDiff,
  MICROML_AUTHOR,
  MICROML_EXAMPLES,
  MICROML_PASSES,
  MICROML_REPO_URL,
  type MicromlExploreResult,
  type MicromlLocation,
  type MicromlRun,
  type PassId,
} from "../../core/microml.ts";
import { runMicroml } from "../../core/microml-runner.ts";
import { appRuntime, useSubscriptionRef, useVm } from "../../core/runtime.ts";
import { ToolchainService, type ToolchainSnapshot } from "../../core/toolchain-service.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { formatBytes } from "./settings/kit.tsx";
import { CodeEditor, type EditorMarker } from "./shared/CodeEditor.tsx";
import { Empty, IconButton, Note, PaneSwitch, Segmented } from "./shared/tool.tsx";

type StageId = PassId | "c" | "result";

interface StageDef {
  readonly id: StageId;
  readonly title: string;
  readonly short: string;
  readonly description: string;
}

const STAGES: readonly StageDef[] = [
  { id: "result", title: "Résultat", short: "Résultat", description: "Le programme est exécuté deux fois : par l’interprète de microML, puis compilé par gcc. Les deux doivent dire la même chose." },
  ...MICROML_PASSES.map((p) => ({ id: p.id, title: p.title, short: p.short, description: p.description })),
  {
    id: "c",
    title: "Code C",
    short: "C",
    description: "Le programme traduit en C, puis compilé par gcc avec la bibliothèque de microML.",
  },
];

const STORAGE_KEY = "unkernelos.microml.source.v1";

const loadSaved = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};
const save = (src: string) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, src);
  } catch {
    // storage unavailable (private mode) — editing still works
  }
};

/** Character offsets of a microML location inside `src` (1-based line, 0-based col). */
function locToRange(src: string, loc: MicromlLocation): [number, number] | null {
  const lines = src.split("\n");
  const offsetOf = (line: number, col: number) => {
    let off = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) off += lines[i]!.length + 1;
    return off + col;
  };
  if (loc.line < 1 || loc.line > lines.length) return null;
  const start = offsetOf(loc.line, loc.col);
  const end = Math.max(start + 1, offsetOf(loc.endLine, loc.endCol));
  return [Math.min(start, src.length), Math.min(end, src.length)];
}

const TOOLCHAIN_PLACEHOLDER = { tools: {}, logs: [], busy: false } as unknown as ToolchainSnapshot;

export const MicromlExplorerApp: React.FC = () => {
  const [source, setSource] = useState<string>(() => loadSaved() ?? MICROML_EXAMPLES[0]!.source);
  const [result, setResult] = useState<MicromlExploreResult | null>(null);
  const [ranSource, setRanSource] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [vmError, setVmError] = useState<string | null>(null);
  const [stage, setStage] = useState<StageId>("result");
  const [pane, setPane] = useState<"list" | "detail">("list");
  const [showDiff, setShowDiff] = useState(true);
  const [showNames, setShowNames] = useState(true);

  const toolchain = useSubscriptionRef(Effect.map(ToolchainService, (t) => t.stateRef), TOOLCHAIN_PLACEHOLDER);
  const micromlTool = toolchain.tools?.microml;
  const installing = micromlTool?.status === "installing";
  const vmReady = useVm((v) => v.phase === "running");

  const { micromlDraft } = useWm();

  const runSeq = useRef(0);

  const run = useCallback(async (src: string) => {
    const seq = ++runSeq.current;
    setRunning(true);
    setVmError(null);
    const res = await appRuntime.runPromise(Effect.either(runMicroml(src, "full")));
    if (seq !== runSeq.current) return;
    setRunning(false);
    if (res._tag === "Left") {
      const e = res.left as { _tag?: string; message?: string; stderr?: string };
      setVmError(
        e._tag === "KernelNotRunningError" ? "Linux n’est pas encore démarré." : e.stderr || e.message || String(e._tag)
      );
      return;
    }
    setResult(res.right);
    setRanSource(src);
    if (res.right.error?.stage) setStage(res.right.error.stage);
  }, []);

  const autoRan = useRef(false);

  // Draft pushed from the Notebook ("Explore" on a microML cell)
  useEffect(() => {
    if (!micromlDraft) return;
    setSource(micromlDraft.source);
    save(micromlDraft.source);
    wmStore.clearMicromlDraft(micromlDraft.id);
    if (vmReady) {
      autoRan.current = true; // the draft run supersedes the initial auto-run
      void run(micromlDraft.source);
    }
  }, [micromlDraft, vmReady, run]);

  // First compile as soon as Linux is up
  useEffect(() => {
    if (vmReady && !autoRan.current) {
      autoRan.current = true;
      void run(source);
    }
  }, [vmReady, run, source]);

  // Re-run once the toolchain install finishes
  const prevToolStatus = useRef(micromlTool?.status);
  useEffect(() => {
    if (prevToolStatus.current === "installing" && micromlTool?.status === "installed") void run(source);
    prevToolStatus.current = micromlTool?.status;
  }, [micromlTool?.status, run, source]);

  const updateSource = (next: string) => {
    setSource(next);
    save(next);
  };

  const loadExample = (id: string) => {
    const ex = MICROML_EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    updateSource(ex.source);
    if (vmReady) void run(ex.source);
  };

  const install = () => {
    appRuntime.runFork(Effect.flatMap(ToolchainService, (t) => t.installTool("microml")).pipe(Effect.ignore));
  };

  const stale = result !== null && ranSource !== source;
  const error = result?.error ?? null;
  const errorRange = useMemo(
    () => (error?.loc && !stale ? locToRange(source, error.loc) : null),
    [error, source, stale]
  );
  const errorLine = error?.loc && !stale ? error.loc.line : null;
  const markers = useMemo<EditorMarker[]>(
    () => (errorRange ? [{ start: errorRange[0], end: errorRange[1], kind: "error" }] : []),
    [errorRange]
  );
  const errorLines = useMemo(() => (errorLine ? [errorLine] : []), [errorLine]);

  // ---- stage status --------------------------------------------------------
  const errorIdx = error?.stage ? STAGES.findIndex((s) => s.id === error.stage) : -1;
  const stageStatus = (id: StageId, idx: number): "ok" | "error" | "skipped" | "idle" => {
    if (!result || !result.installed) return "idle";
    if (error) {
      if (id === "result") return "skipped";
      if (errorIdx < 0) return id === "parsing" ? "error" : "skipped";
      if (idx < errorIdx) return "ok";
      if (idx === errorIdx) return "error";
      return "skipped";
    }
    if (id === "result") return result.nativeRun ? "ok" : "idle";
    if (id === "c") return result.compile?.ok ? "ok" : result.compile ? "error" : "idle";
    return result.stages[id as PassId] !== undefined ? "ok" : "idle";
  };

  const stageDef = STAGES.find((s) => s.id === stage)!;
  const passDef = MICROML_PASSES.find((p) => p.id === stage);
  const stageText = stage === "c" ? (result?.cSource ?? "") : (result?.stages[stage as PassId] ?? "");
  const prevPass = passDef
    ? [...MICROML_PASSES.slice(0, MICROML_PASSES.findIndex((p) => p.id === passDef.id))]
        .reverse()
        .find((p) => p.kind === passDef.kind && p.id !== "typer" && result?.stages[p.id] !== undefined)
    : undefined;
  const diffAvailable = Boolean(passDef && stage !== "typer" && prevPass);
  const diff = useMemo(() => {
    if (!diffAvailable || !showDiff || !prevPass || !result) return null;
    return lineDiff(result.stages[prevPass.id] ?? "", stageText);
  }, [diffAvailable, showDiff, prevPass, result, stageText]);
  const diffStats = diff
    ? { add: diff.filter((d) => d.kind === "add").length, del: diff.filter((d) => d.kind === "del").length }
    : null;
  const lang = stage === "c" ? "c" : passDef?.kind === "ir" ? "ir" : "ml";
  const hlOpts = { nameMap: result?.nameMap ?? {}, showNames };

  const evalRun = result?.evalRun ?? null;
  const nativeRun = result?.nativeRun ?? null;
  const agree =
    evalRun && nativeRun ? evalRun.stdout === nativeRun.stdout && evalRun.exitCode === nativeRun.exitCode : null;
  const typeAgree = result ? result.types.filter((t) => t.agrees === true).length : 0;
  const typeCompared = result ? result.types.filter((t) => t.agrees !== null).length : 0;

  const notInstalled = result !== null && !result.installed;

  const code = "m-0 min-h-full p-3 font-mono text-[length:var(--hz-text-s)] leading-[1.6] whitespace-pre";
  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <select className="tl-field !w-auto min-w-0 max-w-64" aria-label="Exemples" value="" onChange={(e) => loadExample(e.target.value)}>
          <option value="" disabled>Exemples</option>
          {MICROML_EXAMPLES.map((ex) => <option key={ex.id} value={ex.id} title={ex.blurb}>{ex.title}</option>)}
        </select>
        <span className="tl-grow tl-small tl-cut tl-wide" title={result?.version ?? undefined}>Un petit OCaml, par {MICROML_AUTHOR}</span>
        <IconButton className="@max-[760px]/tl:ml-auto" label="Voir microML sur GitHub" icon={ExternalLink} onClick={() => window.open(MICROML_REPO_URL, "_blank", "noopener")} />
        <button type="button" className="hz-btn hz-btn-primary" title="Ctrl+Entrée" disabled={running || !vmReady} onClick={() => { setPane("detail"); void run(source); }}>
          {running ? <Loader2 size={15} className="tl-spin" /> : <Play size={15} />}Exécuter
        </button>
      </div>

      <div className="tl-panes" data-even data-pane={pane}>
        <section className="tl-pane" aria-label="Programme">
          <CodeEditor label="Programme microML" value={source} onChange={updateSource} lang="ml" onRun={() => void run(source)} markers={markers} errorLines={errorLines} />
          {error && !stale && (
            <div className="p-2.5">
              <Note tone="bad">
                <strong>Erreur{error.stage ? `, étape « ${STAGES.find((s) => s.id === error.stage)?.title ?? error.stage} »` : ""}{error.loc ? `, ligne ${error.loc.line}` : ""}</strong>
                <pre className="tl-mono max-h-40 overflow-auto whitespace-pre-wrap text-[length:var(--hz-text-s)]">{error.message}</pre>
              </Note>
            </div>
          )}
        </section>

        <section className="tl-pane" aria-label="Étapes de la compilation">
          <div className="tl-bar !px-3">
            <div className="tl-tabs" role="tablist" aria-label="Étapes">
              {STAGES.map((s, i) => {
                const st = stageStatus(s.id, i);
                return (
                  <button key={s.id} type="button" role="tab" aria-selected={s.id === stage} title={s.description} onClick={() => setStage(s.id)}>
                    {st === "error" && <span className="tl-dot mr-1.5" data-bad aria-label="Erreur" />}{s.short}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-2 border-b border-(--hz-line) px-3.5 py-2.5">
            <p className="tl-small">{stageDef.description}</p>
            {(diffAvailable || (passDef && stage !== "parsing" && Object.keys(result?.nameMap ?? {}).length > 0)) && (
              <div className="tl-actions gap-x-5">
                {diffAvailable && (
                  <label className="tl-check"><input type="checkbox" checked={showDiff} onChange={(e) => setShowDiff(e.target.checked)} />
                    Changements{diffStats && <span className="tl-small tl-num" title={`Depuis « ${prevPass?.title} »`}>+{diffStats.add} −{diffStats.del}</span>}
                  </label>
                )}
                {passDef && stage !== "parsing" && Object.keys(result?.nameMap ?? {}).length > 0 && (
                  <label className="tl-check" title="Au lieu de v1, v2…"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} />Noms d’origine</label>
                )}
              </div>
            )}
          </div>

          <div className="tl-scroll tl-code">
            {!vmReady ? (
              <Empty title="Linux démarre">Le programme sera compilé dès que la machine sera prête.</Empty>
            ) : notInstalled ? (
              <Empty icon={Download} title="microML n’est pas installé" actions={
                <button type="button" className="hz-btn" disabled={installing} onClick={install}>
                  {installing ? <Loader2 size={15} className="tl-spin" /> : <Download size={15} />}{installing ? "Installation…" : "Installer microML"}
                </button>
              }>
                Environ 14 Mo, avec les outils OCaml nécessaires.
                {(installing || micromlTool?.status === "error") && <span className="tl-out mt-3 block max-h-32 text-left">{micromlTool?.error ?? toolchain.logs.slice(-8).join("\n")}</span>}
              </Empty>
            ) : vmError ? (
              <Empty title="microML n’a pas pu s’exécuter">{vmError}</Empty>
            ) : !result ? (
              <Empty title="Compilation…">Toutes les étapes s’exécutent dans Linux.</Empty>
            ) : stage === "result" ? (
              error ? <Empty title="Le programme ne compile pas">L’erreur est indiquée sous le programme.</Empty> : (
                <div className="tl-page !gap-5">
                  {agree !== null && <Note tone={agree ? "ok" : "bad"}>{agree ? "Les deux exécutions donnent le même résultat." : "Les deux exécutions ne donnent pas le même résultat."}{typeCompared > 0 && ` Types identiques à ceux d’OCaml : ${typeAgree} sur ${typeCompared}.`}</Note>}
                  <Run title="Interprété" detail="microml --eval" run={evalRun} />
                  <Run title="Compilé" detail={nativeRun ? `gcc -O0, ${formatBytes(nativeRun.sizeBytes)}` : "gcc -O0"} run={nativeRun} />
                </div>
              )
            ) : stage === "typer" ? (
              <TypesView result={result} showNames={showNames} />
            ) : stage === "c" ? (
              <CView result={result} code={code} />
            ) : stageText ? (
              diff ? (
                <pre className="m-0 w-max min-w-full py-2 font-mono text-[length:var(--hz-text-s)] leading-[1.6]">
                  {diff.map((d, i) => (
                    <div key={i} className="flex px-3" style={d.kind === "add" ? { background: "color-mix(in srgb, var(--hz-ok) 14%, transparent)" } : d.kind === "del" ? { background: "var(--hz-danger-soft)" } : undefined}>
                      <span className="tl-dim w-4 shrink-0 select-none">{d.kind === "add" ? "+" : d.kind === "del" ? "−" : " "}</span>
                      <span className="whitespace-pre" dangerouslySetInnerHTML={{ __html: highlight(d.text, lang, hlOpts) || " " }} />
                    </div>
                  ))}
                </pre>
              ) : <pre className={code} dangerouslySetInnerHTML={{ __html: highlight(stageText, lang, hlOpts) }} />
            ) : (
              <Empty title={error ? "Étape non atteinte" : "Rien à montrer"}>{error ? "La compilation s’est arrêtée avant." : "Cette étape n’a rien produit pour ce programme."}</Empty>
            )}
          </div>
        </section>
      </div>
      <PaneSwitch value={pane} options={[{ value: "list", label: "Programme" }, { value: "detail", label: "Résultat" }]} onChange={setPane} />
    </div>
  );
};

const Run: React.FC<{ title: string; detail: string; run: MicromlRun | null }> = ({ title, detail, run }) => (
  <section className="tl-section">
    <div className="tl-between">
      <h3>{title} <span className="tl-small font-normal">{detail}</span></h3>
      {run && <span className={`tl-num ${run.exitCode === 0 ? "tl-small" : "tl-bad"}`}>{run.timedOut ? "Trop long, arrêté" : run.exitCode ? `Échec, code ${run.exitCode}` : `${run.ms} ms`}</span>}
    </div>
    <pre className="tl-out">{run ? run.stdout || "(rien d’affiché)" : "…"}{run?.stderr ? <span className="tl-bad block">{run.stderr}</span> : null}</pre>
  </section>
);

const TypesView: React.FC<{ result: MicromlExploreResult; showNames: boolean }> = ({ result, showNames }) => {
  const [view, setView] = useState<"table" | "raw">("table");
  return (
    <div className="tl-page !gap-3 !px-3.5 !pt-3">
      <div className="tl-between">
        <p className="tl-small">{result.ocamlOk === false ? "OCaml refuse ce programme, seuls les types de microML sont affichés." : "À gauche microML, à droite OCaml."}</p>
        <Segmented label="Présentation" value={view} options={[{ value: "table", label: "Tableau" }, { value: "raw", label: "Sortie brute" }]} onChange={setView} />
      </div>
      {view === "raw" ? (
        <pre className="tl-out !whitespace-pre" dangerouslySetInnerHTML={{ __html: highlight(result.stages.typer ?? "", "ml", { nameMap: result.nameMap, showNames }) }} />
      ) : result.types.length === 0 ? (
        <p className="tl-muted">Ce programme ne définit rien de typé.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full font-mono text-[length:var(--hz-text-s)] [&_td]:border-t [&_td]:border-(--hz-line) [&_:is(td,th)]:px-2 [&_:is(td,th)]:py-2 [&_:is(td,th)]:text-left [&_:is(td,th)]:align-top">
            <thead className="tl-small"><tr><th className="font-medium">Nom</th><th className="font-medium">microML</th><th className="font-medium">OCaml</th><th /></tr></thead>
            <tbody>
              {result.types.map((t, i) => (
                <tr key={`${t.vname}-${i}`}>
                  <td className="whitespace-nowrap" title={t.vname}>{t.name ?? t.vname}</td>
                  <td dangerouslySetInnerHTML={{ __html: highlight(t.microml, "ml") }} />
                  <td>{t.ocaml ? <span dangerouslySetInnerHTML={{ __html: highlight(t.ocaml, "ml") }} /> : "—"}</td>
                  <td>{t.agrees === true ? <Check size={15} className="tl-ok inline" aria-label="Identiques" /> : t.agrees === false ? <span className="tl-warn" title="microML et OCaml trouvent des types différents">≠</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result.ocamlOk === false && result.ocamlOutput && (
        <details><summary>Ce que dit OCaml</summary><pre className="tl-out mt-2">{result.ocamlOutput}</pre></details>
      )}
    </div>
  );
};

const CView: React.FC<{ result: MicromlExploreResult; code: string }> = ({ result, code }) => (
  <>
    {result.compile && (
      <p className="tl-small flex flex-wrap items-center gap-2 border-b border-(--hz-line) px-3.5 py-2">
        {result.compile.ok ? <Check size={15} className="tl-ok" /> : <X size={15} className="tl-bad" />}
        {result.compile.ok ? "Compilé" : "La compilation en C a échoué"} en {result.compile.ms} ms{result.nativeRun && `, ${formatBytes(result.nativeRun.sizeBytes)}`}
      </p>
    )}
    {result.compile?.log && <pre className="tl-out m-2.5">{result.compile.log}</pre>}
    {result.cSource
      ? <pre className={code} dangerouslySetInnerHTML={{ __html: highlight(result.cSource, "c") }} />
      : <Empty title={result.error ? "Étape non atteinte" : "Aucun code C"}>{result.error ? "La compilation s’est arrêtée avant." : undefined}</Empty>}
  </>
);
