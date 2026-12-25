import { Effect } from "effect";
import { Check, ChevronRight, Download, Ellipsis, ExternalLink, HelpCircle, Loader2, Maximize2, Minus, PanelLeft, PanelRight, Pause, Play, Plus, Save, Sigma, SkipBack, SlidersHorizontal, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MICROML_REPO_URL } from "../../core/microml.ts";
import {
  contextOf,
  declaredTypes,
  describeFormula,
  dischargedBy,
  explainError,
  globalFacts,
  nodeAtOffset,
  POULE_SYMBOLS,
  POULE_EXAMPLES,
  POULE_LEVELS,
  POULE_RULES,
  parseFormula,
  postOrder,
  prettyFormula,
  rangeToOffsets,
  ruleHelp,
  ruleName,
  ruleView,
  suggestSteps,
  toBussproofs,
  translateError,
  type DerivNode,
  type PouleLevel,
  type PouleResult,
  type PouleTheorem,
} from "../../core/poule.ts";
import { runPoule } from "../../core/poule-runner.ts";
import { appRuntime, GuestFsService, useSubscriptionRef, useVm } from "../../core/runtime.ts";
import { ToolchainService, type ToolchainSnapshot } from "../../core/toolchain-service.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askReplace, askText } from "../horizon/ask.ts";
import { StoryView } from "./proof/StoryView.tsx";
import { CodeEditor, type CodeEditorHandle, type EditorMarker } from "./shared/CodeEditor.tsx";
import { CopyButton, Empty, IconButton, Note, PaneSwitch, Popover, Segmented } from "./shared/tool.tsx";
import "./proof/proof.css";

const STORAGE_KEY = "unkernelos.poule.source.v1";
const GUIDE_KEY = "unkernelos.poule.guide.v1";
const WELCOME_KEY = "unkernelos.poule.welcome.v1";

const loadWelcome = (): boolean => {
  try {
    return window.localStorage.getItem(WELCOME_KEY) !== "seen";
  } catch {
    return true;
  }
};
const loadGuide = (): boolean => {
  try {
    return window.localStorage.getItem(GUIDE_KEY) !== "off";
  } catch {
    return true;
  }
};
const TOOLCHAIN_PLACEHOLDER = { tools: {}, logs: [], busy: false } as unknown as ToolchainSnapshot;

const load = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};
const store = (src: string) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, src);
  } catch {
    // storage unavailable — editing still works
  }
};

const QUICK_SYMBOLS: readonly { label: string; insert: string; title: string }[] = [
  { label: "∀", insert: "forall x : T, ", title: "Pour tout (forall)" },
  { label: "∃", insert: "exists x : T, ", title: "Il existe (exists)" },
  { label: "→", insert: " -> ", title: "Implique (->)" },
  { label: "∧", insert: " /\\ ", title: "Et (/\\)" },
  { label: "∨", insert: " \\/ ", title: "Ou (\\/)" },
  { label: "¬", insert: "~", title: "Non (~)" },
  { label: "⊥", insert: "Bot", title: "Absurde (Bot)" },
  { label: "(*@…*)", insert: "(*@ nom(x) : lecture usuelle — définition rigoureuse *)\n", title: "Ajouter un mot au vocabulaire du récit" },
];

/** Quantifiers, connectives and negations stand out from the names. */
const FormulaText: React.FC<{ text: string; className?: string }> = ({ text, className = "" }) => {
  const tokens = useMemo(() => {
    const out: { text: string; cls: string }[] = [];
    const re =
      /(∀|∃|→|↔|∧|∨|¬|⊥|<->|->|\/\\|\\\/|\b(?:forall|exists|Bot|False)\b|[(),.:~]|[A-Z][A-Za-z0-9_']*|[a-z_][A-Za-z0-9_']*|\s+|.)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const tok = m[0]!;
      let cls = "";
      if (tok === "∀" || tok === "∃" || tok === "forall" || tok === "exists") {
        cls = "text-(--hz-accent) font-semibold";
      } else if (tok === "→" || tok === "↔" || tok === "->" || tok === "<->") {
        cls = "text-(--hz-code-blue)";
      } else if (tok === "∧" || tok === "∨" || tok === "/\\" || tok === "\\/") {
        cls = "text-(--hz-code-blue)";
      } else if (tok === "¬" || tok === "⊥" || tok === "~" || tok === "Bot" || tok === "False") {
        cls = "text-(--hz-danger) font-semibold";
      } else if (/^[(),.:]$/.test(tok)) {
        cls = "text-(--hz-dim)";
      }
      out.push({ text: tok, cls });
    }
    return out;
  }, [text]);

  return (
    <span className={className}>
      {tokens.map((t, i) => (
        <span key={i} className={t.cls}>
          {t.text}
        </span>
      ))}
    </span>
  );
};

/** The zoom at which the tree takes the width of its frame. */
const fitted = (frame: HTMLElement, tree: HTMLElement, zoom: number): number => {
  const shown = (tree.getBoundingClientRect().width / Math.max(1, frame.getBoundingClientRect().width)) * frame.clientWidth;
  return +((frame.clientWidth - 40) / Math.max(1, shown / zoom)).toFixed(2);
};

type View = "tree" | "story" | "outline" | "rules";

export const ProofStudioApp: React.FC = () => {
  const [source, setSource] = useState<string>(() => load() ?? POULE_EXAMPLES[0]!.source);
  const [result, setResult] = useState<PouleResult | null>(null);
  const [checkedSource, setCheckedSource] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [vmError, setVmError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [unicode, setUnicode] = useState(true);
  const [view, setView] = useState<View>("tree");
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  /** Explicitly selected node, tied to its theorem (node ids are per theorem). */
  const [selection, setSelection] = useState<{ label: string; id: number } | null>(null);
  const [hoverNodeId, setHoverNodeId] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [replayStep, setReplayStep] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [guide, setGuideState] = useState<boolean>(loadGuide);
  const [helpOpen, setHelpOpenState] = useState<boolean>(loadWelcome);

  /** In a narrow window, the one part on screen. */
  const [pane, setPane] = useState<"code" | "proof" | "step">("proof");
  const [showEditor, setShowEditor] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [editorRatio, setEditorRatio] = useState(37); // percent width on desktop
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const touchPanRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const setHelpOpen = (open: boolean) => {
    setHelpOpenState(open);
    if (!open) {
      try {
        window.localStorage.setItem(WELCOME_KEY, "seen");
      } catch {
        // per-viewer preference only
      }
    }
  };
  const setGuide = (on: boolean) => {
    setGuideState(on);
    try {
      window.localStorage.setItem(GUIDE_KEY, on ? "on" : "off");
    } catch {
      // per-viewer preference only
    }
  };

  const toolchain = useSubscriptionRef(Effect.map(ToolchainService, (t) => t.stateRef), TOOLCHAIN_PLACEHOLDER);
  const tool = toolchain.tools?.microml;
  const installing = tool?.status === "installing";
  const vmReady = useVm((v) => v.phase === "running");
  const { pouleDraft, activeWorkspaceDir } = useWm();

  const splitContainerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<CodeEditorHandle>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const runSeq = useRef(0);

  const fmt = useCallback((f: string) => (unicode ? prettyFormula(f) : f), [unicode]);

  const activeExample = useMemo(
    () => POULE_EXAMPLES.find((ex) => ex.source.trim() === source.trim()) ?? null,
    [source]
  );

  // Draggable split pane handler
  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMove = (e: PointerEvent) => {
      const box = splitContainerRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0) return;
      const pct = ((e.clientX - box.left) / box.width) * 100;
      setEditorRatio(Math.max(22, Math.min(60, pct)));
    };
    const onUp = () => setIsDraggingSplit(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [isDraggingSplit]);

  const check = useCallback(async (src: string) => {
    const seq = ++runSeq.current;
    setRunning(true);
    setVmError(null);
    const res = await appRuntime.runPromise(Effect.either(runPoule(src)));
    if (seq !== runSeq.current) return;
    setRunning(false);
    if (res._tag === "Left") {
      const e = res.left as { _tag?: string; message?: string; stderr?: string };
      setVmError(
        e._tag === "KernelNotRunningError"
          ? "Linux n’est pas encore démarré."
          : e.stderr || e.message || String(e._tag)
      );
      return;
    }
    setResult(res.right);
    setCheckedSource(src);
  }, []);

  const updateSource = (next: string) => {
    setSource(next);
    store(next);
  };

  // Live checking (debounced)
  useEffect(() => {
    if (!live || !vmReady || source === checkedSource) return;
    const t = setTimeout(() => void check(source), 550);
    return () => clearTimeout(t);
  }, [source, live, vmReady, check, checkedSource]);

  // First check once Linux is up (also covers live = off)
  const firstRun = useRef(false);
  useEffect(() => {
    if (vmReady && !firstRun.current) {
      firstRun.current = true;
      void check(source);
    }
  }, [vmReady, check, source]);

  // Draft from a Notebook `poule` cell
  useEffect(() => {
    if (!pouleDraft) return;
    updateSource(pouleDraft.source);
    wmStore.clearPouleDraft(pouleDraft.id);
    if (vmReady) {
      firstRun.current = true;
      void check(pouleDraft.source);
    }
  }, [pouleDraft, vmReady, check]);

  // Re-check after installing / updating microML
  const prevTool = useRef(tool?.status);
  useEffect(() => {
    if (prevTool.current === "installing" && tool?.status === "installed") void check(source);
    prevTool.current = tool?.status;
  }, [tool?.status, check, source]);

  const stale = checkedSource !== source;
  const theorems = result?.theorems ?? [];
  const theorem: PouleTheorem | null =
    theorems.find((t) => t.label === selectedLabel) ?? theorems.find((t) => !t.ok) ?? theorems[0] ?? null;

  const nodes = useMemo(() => (theorem?.tree ? postOrder(theorem.tree) : []), [theorem]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const explicitNode =
    selection && theorem && selection.label === theorem.label ? (nodeById.get(selection.id) ?? null) : null;
  const selectedNode = explicitNode ?? theorem?.tree ?? null;
  const hoverNode = hoverNodeId !== null ? (nodeById.get(hoverNodeId) ?? null) : null;

  // a new theorem starts with the whole proof visible & auto-fits if wider than viewport
  useEffect(() => {
    setReplayStep(null);
    setPlaying(false);
    setZoom(1);
    const raf = requestAnimationFrame(() => {
      const c = canvasRef.current;
      const t = treeRef.current;
      if (!c || !t) return;
      setZoom((z) => Math.max(0.45, Math.min(1, fitted(c, t, z))));
      requestAnimationFrame(() => { c.scrollLeft = Math.max(0, (c.scrollWidth - c.clientWidth) / 2); });
    });
    return () => cancelAnimationFrame(raf);
  }, [theorem?.label]);

  // Replay animation: reveal the derivation leaf → root, one inference at a time
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setReplayStep((s) => (s ?? -1) + 1), 420);
    return () => clearInterval(t);
  }, [playing]);
  useEffect(() => {
    if (playing && replayStep !== null && replayStep >= nodes.length - 1) {
      setPlaying(false);
      setReplayStep(null);
    }
  }, [playing, replayStep, nodes.length]);
  const visible = useMemo(
    () => (replayStep === null ? null : new Set(nodes.slice(0, replayStep + 1).map((n) => n.id))),
    [replayStep, nodes]
  );

  // ---- editor markers -------------------------------------------------------
  const markers = useMemo<EditorMarker[]>(() => {
    if (!result || stale) return [];
    const out: EditorMarker[] = [];
    for (const t of result.theorems) {
      if (!t.ok && t.errorLoc) {
        const [a, b] = rangeToOffsets(source, t.errorLoc);
        out.push({ start: a, end: b, kind: "error" });
      }
    }
    if (result.fatal?.loc) {
      const [a, b] = rangeToOffsets(source, result.fatal.loc);
      out.push({ start: a, end: b, kind: "error" });
    }
    const focus = hoverNode ?? (view !== "rules" ? explicitNode : null);
    if (focus?.loc) {
      const [a, b] = rangeToOffsets(source, focus.loc);
      out.push({ start: a, end: b, kind: "focus" });
    }
    return out;
  }, [result, stale, source, hoverNode, explicitNode, view]);
  const errorLines = useMemo(() => {
    if (!result || stale) return [];
    const ls = result.theorems.filter((t) => !t.ok && t.errorLoc).map((t) => t.errorLoc!.line);
    if (result.fatal?.loc) ls.push(result.fatal.loc.line);
    return ls;
  }, [result, stale]);

  // ---- cursor → goal sync ----------------------------------------------------
  const onCursor = useCallback(
    (offset: number) => {
      if (!result || stale) return;
      let best: { t: PouleTheorem; n: DerivNode } | null = null;
      for (const t of result.theorems) {
        if (!t.tree) continue;
        const n = nodeAtOffset(source, t.tree, offset);
        if (n) {
          best = { t, n };
          break;
        }
      }
      if (best) {
        setSelectedLabel(best.t.label);
        setSelection({ label: best.t.label, id: best.n.id });
      }
    },
    [result, stale, source]
  );

  const selectTheorem = (t: PouleTheorem) => {
    setSelectedLabel(t.label);
    setSelection(null);
    const loc = t.tree?.loc ?? t.errorLoc;
    if (loc && !stale) {
      const [a, b] = rangeToOffsets(source, loc);
      editorRef.current?.reveal(a, b);
    }
  };

  const selectNode = (n: DerivNode) => {
    if (theorem) setSelection({ label: theorem.label, id: n.id });
    if (n.loc && !stale) {
      const [a] = rangeToOffsets(source, n.loc);
      editorRef.current?.reveal(a);
    }
  };

  const loadExample = (id: string) => {
    const ex = POULE_EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    updateSource(ex.source);
    setSelectedLabel(null);
    if (vmReady) void check(ex.source);
  };

  const savedTo = useRef("");
  const saveToWorkspace = async () => {
    const dir = activeWorkspaceDir || "/home/user/workspace";
    const defaultName = `${activeExample?.id || "preuves"}.poule`;
    const chosen = await askText({ title: "Enregistrer la preuve", text: `Dans ${dir}`, value: defaultName, action: "Enregistrer" });
    if (!chosen?.trim()) return;
    const full = chosen.startsWith("/") ? chosen.trim() : `${dir}/${chosen.trim()}`.replace(/\/+/g, "/");
    if (full !== savedTo.current) {
      const there = await appRuntime.runPromise(Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.exists(full))));
      if (there._tag === "Right" && there.right && !(await askReplace([full.split("/").pop()!]))) return;
    }
    const res = await appRuntime.runPromise(
      Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.writeFileText(full, source)))
    );
    if (res._tag === "Right") {
      savedTo.current = full;
      wmStore.pushToast("Preuve enregistrée", full, "success");
    } else {
      wmStore.pushToast("La preuve n’a pas été enregistrée", res.left.message, "error");
    }
  };

  const install = () => {
    appRuntime.runFork(Effect.flatMap(ToolchainService, (t) => t.installTool("microml")).pipe(Effect.ignore));
  };

  const fit = () => {
    const c = canvasRef.current;
    const t = treeRef.current;
    if (c && t) setZoom((z) => Math.max(0.35, Math.min(1.5, fitted(c, t, z))));
  };

  // Click-and-drag panning on the Gentzen tree canvas
  const onCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (view !== "tree" || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input, a, select")) return;
    const c = canvasRef.current;
    if (!c) return;
    panStateRef.current = { x: e.clientX, y: e.clientY, left: c.scrollLeft, top: c.scrollTop };
    setIsPanning(true);
  };

  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e: MouseEvent) => {
      const p = panStateRef.current;
      const c = canvasRef.current;
      if (!p || !c) return;
      c.scrollLeft = p.left - (e.clientX - p.x);
      c.scrollTop = p.top - (e.clientY - p.y);
    };
    const onUp = () => {
      panStateRef.current = null;
      setIsPanning(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isPanning]);

  const onCanvasWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (view === "tree" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setZoom((z) => Math.max(0.35, Math.min(1.6, +(z - e.deltaY * 0.0015).toFixed(2))));
    }
  };

  // iPad & Mobile 1-finger pan + 2-finger pinch-to-zoom on Gentzen proof tree!
  const onCanvasTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (view !== "tree" || !theorem?.ok) return;
    if (e.touches.length === 2) {
      const a = e.touches[0]!;
      const b = e.touches[1]!;
      pinchRef.current = {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        startZoom: zoom,
      };
      touchPanRef.current = null;
      return;
    }
    if (e.touches.length === 1 && !(e.target as HTMLElement).closest("button, input, a, select")) {
      const c = canvasRef.current;
      const t = e.touches[0]!;
      if (c) {
        touchPanRef.current = { x: t.clientX, y: t.clientY, left: c.scrollLeft, top: c.scrollTop };
      }
    }
  };

  const onCanvasTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (view !== "tree" || !theorem?.ok) return;
    if (e.touches.length === 2 && pinchRef.current) {
      const a = e.touches[0]!;
      const b = e.touches[1]!;
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinchRef.current.dist > 10) {
        const next = pinchRef.current.startZoom * (dist / pinchRef.current.dist);
        setZoom(Math.max(0.35, Math.min(1.8, +next.toFixed(2))));
      }
      return;
    }
    if (e.touches.length === 1 && touchPanRef.current && canvasRef.current) {
      const t = e.touches[0]!;
      canvasRef.current.scrollLeft = touchPanRef.current.left - (t.clientX - touchPanRef.current.x);
      canvasRef.current.scrollTop = touchPanRef.current.top - (t.clientY - touchPanRef.current.y);
    }
  };

  const onCanvasTouchEnd = () => {
    pinchRef.current = null;
    touchPanRef.current = null;
  };

  // Expert keyboard navigation: ↓ toward the conclusion, ↑ to a premise, ←/→ siblings, [ / ] theorems
  const onTreeKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "[" || e.key === "]") {
      const i = theorems.findIndex((t) => t.label === theorem?.label);
      const next = theorems[(i + (e.key === "]" ? 1 : -1) + theorems.length) % Math.max(1, theorems.length)];
      if (next) selectTheorem(next);
      e.preventDefault();
      return;
    }
    const cur = selectedNode;
    if (!cur || !theorem?.ok) return;
    let target: DerivNode | null | undefined = null;
    if (e.key === "ArrowDown") target = cur.parent;
    else if (e.key === "ArrowUp") target = cur.children[0];
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const sibs = cur.parent?.children ?? [];
      const i = sibs.indexOf(cur);
      target = sibs[i + (e.key === "ArrowRight" ? 1 : -1)];
    } else if (e.key === "Home") target = theorem.tree;
    if (target) {
      e.preventDefault();
      selectNode(target);
    }
  };

  const proved = theorems.filter((t) => t.ok).length;
  const rejected = theorems.length - proved;
  const types = useMemo(() => declaredTypes(source), [source]);
  const facts = useMemo(() => globalFacts(source), [source]);
  const inspectorEligible = Boolean(theorem?.ok && view !== "rules" && view !== "story" && selectedNode);

  // ---- render ---------------------------------------------------------------
  const usable = Boolean(result?.installed && !result.outdated);
  const bad = Boolean(result?.fatal) || rejected > 0;
  const treeShown = Boolean(usable && theorem?.ok && view === "tree" && !helpOpen);
  const stepShown = inspectorEligible && !helpOpen;
  const shownPane = pane === "step" && !stepShown ? "proof" : pane;
  const jump = () => {
    if (!theorem?.errorLoc || stale) return;
    const [a, b] = rangeToOffsets(source, theorem.errorLoc);
    setPane("code");
    setShowEditor(true);
    requestAnimationFrame(() => editorRef.current?.reveal(a, b));
  };
  const insert = (snippet: string) => {
    setPane("code");
    setShowEditor(true);
    requestAnimationFrame(() => editorRef.current?.insert(snippet));
  };
  const statement = theorem?.ok ? (theorem.formula ?? theorem.tree!.concl) : "";

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <select className="tl-field !w-auto min-w-0 max-w-60" aria-label="Exemples" value={activeExample?.id ?? ""} onChange={(e) => loadExample(e.target.value)}>
          <option value="" disabled>{activeExample ? "Exemples" : "Ma preuve"}</option>
          {(Object.keys(POULE_LEVELS) as PouleLevel[]).map((lvl) => (
            <optgroup key={lvl} label={POULE_LEVELS[lvl]}>
              {POULE_EXAMPLES.filter((ex) => ex.level === lvl).map((ex) => <option key={ex.id} value={ex.id} title={ex.blurb}>{ex.title}</option>)}
            </optgroup>
          ))}
        </select>
        <span className="tl-grow tl-row tl-wide" role="status">
          {usable && (
            <>
              {running ? <Loader2 size={15} className="tl-spin" /> : bad ? <X size={15} className="tl-bad" /> : <Check size={15} className="tl-ok" />}
              <span className="tl-muted tl-cut">{result!.fatal ? "Fichier refusé" : `${proved} sur ${theorems.length} prouvé${proved > 1 ? "s" : ""}`}{stale && !running && ", modifié depuis"}</span>
            </>
          )}
        </span>
        <span className="flex @max-[760px]/tl:ml-auto">
          <IconButton className="tl-wide" label={showEditor ? "Masquer le code" : "Afficher le code"} icon={PanelLeft} on={showEditor} onClick={() => setShowEditor((v) => !v)} />
          <IconButton className="tl-wide" label={showInspector ? "Masquer l’étape" : "Afficher l’étape"} icon={PanelRight} on={showInspector} onClick={() => setShowInspector((v) => !v)} />
          <Popover label="Options" icon={SlidersHorizontal}>
            <div className="grid gap-1">
              <label className="tl-check"><input type="checkbox" checked={guide} onChange={(e) => setGuide(e.target.checked)} /><span>Guide<br /><span className="tl-small">Formules lues en français, conseils, erreurs expliquées</span></span></label>
              <label className="tl-check"><input type="checkbox" checked={unicode} onChange={(e) => setUnicode(e.target.checked)} /><span>Symboles mathématiques<br /><span className="tl-small">∀ et → plutôt que forall et -&gt;</span></span></label>
              <label className="tl-check"><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /><span>Vérifier pendant la frappe</span></label>
            </div>
          </Popover>
          <IconButton label="Autres actions" icon={Ellipsis} onClick={(e) => setMenu(below(e))} />
        </span>
        <button type="button" className="hz-btn hz-btn-primary" title="Ctrl+Entrée" disabled={running || !vmReady} onClick={() => { setPane("proof"); void check(source); }}>
          {running ? <Loader2 size={15} className="tl-spin" /> : <Check size={15} />}Vérifier
        </button>
      </div>

      <div
        ref={splitContainerRef}
        className="pf"
        data-pane={shownPane}
        data-code={showEditor || undefined}
        data-step={(showInspector && stepShown) || undefined}
        style={{ "--pf-code": `${editorRatio}%` } as React.CSSProperties}
      >
        <section className="pf-code tl-pane" aria-label="Code">
          <div className="tl-tabs !gap-1 border-b border-(--hz-line) px-2 py-1" role="toolbar" aria-label="Insérer un symbole">
            {QUICK_SYMBOLS.map((s) => (
              <button key={s.label} type="button" className="tl-mono min-w-9 rounded-md hover:bg-(--hz-raised)" onClick={() => editorRef.current?.insert(s.insert)} title={s.title} aria-label={s.title}>{s.label}</button>
            ))}
          </div>
          <CodeEditor ref={editorRef} label="Code Poule" value={source} onChange={updateSource} lang="poule" onRun={() => void check(source)} onCursor={onCursor} markers={markers} errorLines={errorLines} />
          {result?.fatal && !stale && (
            <div className="max-h-[45%] overflow-auto p-2.5">
              <Note tone="bad">
                <strong>Le fichier ne peut pas être vérifié{result.fatal.loc && `, ligne ${result.fatal.loc.line}`}</strong>
                <pre className="tl-mono whitespace-pre-wrap text-[length:var(--hz-text-s)]">{translateError(result.fatal.message)}</pre>
                {guide && explainError(result.fatal.message) && <p className="mt-2 text-(--hz-muted)">{explainError(result.fatal.message)}</p>}
              </Note>
            </div>
          )}
        </section>

        <div
          className="pf-split"
          data-on={isDraggingSplit || undefined}
          role="separator"
          aria-orientation="vertical"
          aria-label="Largeur du code"
          aria-valuenow={Math.round(editorRatio)}
          aria-valuemin={22}
          aria-valuemax={60}
          tabIndex={0}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" ? 3 : e.key === "ArrowLeft" ? -3 : 0;
            if (step) setEditorRatio((v) => Math.max(22, Math.min(60, v + step)));
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            setIsDraggingSplit(true);
          }}
        />

        <section className="pf-proof tl-pane" aria-label="Preuve">
          <div className="pf-heads">
            {theorems.length > 0 && (
              <div className="tl-tabs grow" role="tablist" aria-label="Théorèmes">
                {theorems.map((t) => (
                  <button key={t.label} type="button" role="tab" className="tl-mono" aria-selected={t.label === theorem?.label} title={`${t.ok ? "Prouvé" : "Refusé"}${t.formula ? ` : ${readable(t.formula)}` : ""}`} onClick={() => { setHelpOpen(false); selectTheorem(t); }}>
                    {t.ok ? <Check size={13} className="tl-ok mr-1 inline" /> : <X size={13} className="tl-bad mr-1 inline" />}{t.name ?? "check"}
                  </button>
                ))}
              </div>
            )}
            <Segmented
              label="Présentation" value={view} onChange={(v) => { setHelpOpen(false); setView(v); }}
              options={[{ value: "tree", label: "Arbre" }, { value: "story", label: "Récit" }, { value: "outline", label: "Plan" }, { value: "rules", label: "Règles" }]}
            />
          </div>

          {treeShown && (
            <div className="border-b border-(--hz-line) px-3.5 py-2">
              <div className="tl-mono overflow-x-auto whitespace-nowrap"><FormulaText text={fmt(statement)} /></div>
              {guide && readable(statement) && <p className="tl-small">{readable(statement)}</p>}
            </div>
          )}

          <div
            ref={canvasRef}
            tabIndex={0}
            onKeyDown={onTreeKey}
            onMouseDown={onCanvasMouseDown}
            onWheel={onCanvasWheel}
            onTouchStart={onCanvasTouchStart}
            onTouchMove={onCanvasTouchMove}
            onTouchEnd={onCanvasTouchEnd}
            className="tl-scroll flex flex-col focus-visible:!outline-offset-[-2px]"
            style={treeShown ? { cursor: isPanning ? "grabbing" : "grab", touchAction: "none", userSelect: "none" } : undefined}
          >
            {helpOpen ? (
              <Help onClose={() => setHelpOpen(false)} />
            ) : view === "rules" ? (
              <RulesPanel onInsert={insert} />
            ) : !vmReady ? (
              <Empty title="Linux démarre">Vos preuves seront vérifiées dès que la machine sera prête.</Empty>
            ) : result && !result.installed ? (
              <Empty icon={Download} title="Poule n’est pas installé" actions={<InstallButton installing={installing} onClick={install} label="Installer microML + Poule" />}>Le vérificateur de preuves est fourni avec microML.</Empty>
            ) : result?.outdated ? (
              <Empty icon={Download} title="Une mise à jour est nécessaire" actions={<InstallButton installing={installing} onClick={install} label="Mettre à jour microML" />}>Le microML installé ne sait pas encore vérifier les preuves.</Empty>
            ) : vmError ? (
              <Empty title="Poule n’a pas pu démarrer">{vmError}</Empty>
            ) : !result ? (
              <Empty title="Vérification…">Poule relit la preuve dans Linux.</Empty>
            ) : !theorem ? (
              <Empty icon={Sigma} title="Aucun théorème">Écrivez « theorem nom : formule = preuve », ou choisissez un exemple en haut.</Empty>
            ) : !theorem.ok ? (
              <Rejected theorem={theorem} guide={guide} fmt={fmt} statement={facts.find((f) => f.kind === "theorem" && f.name === theorem.name)?.statement ?? null} onInsert={insert} onJump={jump} />
            ) : view === "story" ? (
              <StoryView
                theorem={theorem}
                source={checkedSource ?? source}
                glossarySource={source}
                onChangeSource={updateSource}
                selectedId={explicitNode?.id ?? null}
                onSelect={(id) => {
                  const n = nodeById.get(id);
                  if (n) selectNode(n);
                }}
                onHover={setHoverNodeId}
              />
            ) : view === "outline" ? (
              <div className="p-3">
                <OutlineNode node={theorem.tree!} depth={0} guide={guide} fmt={fmt} selectedId={selectedNode?.id ?? null} onSelect={selectNode} onHover={setHoverNodeId} />
              </div>
            ) : (
              <div className="m-auto w-max p-5">
                <div ref={treeRef} style={{ zoom }} className="w-fit">
                  <GentzenNode node={theorem.tree!} fmt={fmt} selectedId={selectedNode?.id ?? null} hoverId={hoverNodeId} visible={visible} onSelect={selectNode} onHover={setHoverNodeId} />
                </div>
              </div>
            )}
          </div>

          {treeShown && (
            <div className="pf-foot">
              <IconButton
                label={playing ? "Mettre en pause" : "Rejouer la preuve étape par étape"} icon={playing ? Pause : Play}
                onClick={() => {
                  if (playing) return setPlaying(false);
                  setReplayStep(-1);
                  setPlaying(true);
                }}
              />
              <input
                className="!w-32" type="range" aria-label="Étape montrée" min={0} max={Math.max(0, nodes.length - 1)}
                value={replayStep === null ? nodes.length - 1 : Math.max(0, replayStep)}
                onChange={(e) => {
                  setPlaying(false);
                  const v = Number(e.target.value);
                  setReplayStep(v >= nodes.length - 1 ? null : v);
                }}
              />
              <span className="tl-small tl-num" title={`Profondeur ${theorem!.depth}`}>{replayStep === null ? nodes.length : Math.max(0, replayStep + 1)} sur {nodes.length}</span>
              {replayStep !== null && <IconButton label="Montrer toute la preuve" icon={SkipBack} onClick={() => { setPlaying(false); setReplayStep(null); }} />}
              <span className="pf-legend tl-small" aria-hidden>
                <i data-family="intro" />Construire <i data-family="elim" />Utiliser <i data-family="hyp" />Hypothèse
              </span>
              <span className="ml-auto flex items-center">
                <IconButton label="Réduire" icon={Minus} onClick={() => setZoom((z) => Math.max(0.35, +(z - 0.1).toFixed(2)))} />
                <button type="button" className="tl-num tl-small min-h-9 w-11 border-0 bg-transparent" title="Revenir à 100 %" onClick={() => setZoom(1)}>{Math.round(zoom * 100)} %</button>
                <IconButton label="Agrandir" icon={Plus} onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))} />
                <IconButton label="Ajuster à la largeur" icon={Maximize2} onClick={fit} />
                <CopyButton title="Copier en LaTeX (bussproofs)" text={() => toBussproofs(theorem!.tree!, theorem!.label)} />
              </span>
            </div>
          )}
        </section>

        {stepShown && selectedNode && (
          <GoalPanel node={selectedNode} guide={guide} theorem={theorem!} fmt={fmt} types={types} facts={facts} theorems={theorems} onSelect={selectNode} />
        )}
      </div>

      <PaneSwitch
        value={shownPane} onChange={setPane}
        options={[{ value: "code", label: "Code" }, { value: "proof", label: "Preuve" }, ...(stepShown ? [{ value: "step", label: "Étape" } as const] : [])]}
      />
      {menu && (
        <ActionMenu
          label="Preuves" at={menu} close={() => setMenu(null)}
          actions={[
            { label: "Enregistrer dans un fichier", icon: Save, run: () => void saveToWorkspace() },
            { label: "Comment ça marche", icon: HelpCircle, run: () => { setPane("proof"); setHelpOpen(true); } },
            { label: "Voir Poule sur GitHub", icon: ExternalLink, run: () => window.open(MICROML_REPO_URL, "_blank", "noopener") },
          ]}
        />
      )}
    </div>
  );
};

/** The name of a rule, in the colour of its family. */
const Rule: React.FC<{ rule: string; arg?: boolean; children?: React.ReactNode }> = ({ rule, arg = true, children }) => {
  const rv = ruleView(rule);
  return <span className="pf-rule" data-family={rv.family} title={ruleHelp(rule)}>{rv.label}{arg && rv.arg && ` [${rv.arg}]`}{children}</span>;
};

// ---------------------------------------------------------------------------
// Natural-deduction tree (Gentzen)
// ---------------------------------------------------------------------------

const GentzenNode: React.FC<{
  node: DerivNode;
  fmt: (f: string) => string;
  selectedId: number | null;
  hoverId: number | null;
  visible: Set<number> | null;
  onSelect: (n: DerivNode) => void;
  onHover: (id: number | null) => void;
}> = (props) => {
  const { node, fmt, selectedId, hoverId, visible, onSelect, onHover } = props;
  const rv = ruleView(node.rule);
  const hyp = rv.family === "hyp";
  const shown = visible === null || visible.has(node.id);
  const discharged = dischargedBy(node);
  const label = `${rv.label}${rv.arg ? ` [${rv.arg}]` : ""}`;
  // Room on the right for the name of the rule, so that a sibling never covers it.
  const labelRoom = 16 + (label.length + (discharged.length ? discharged.join(",").length + 1 : 0)) * 7;
  const conclusion = (
    <button
      type="button"
      className="pf-node"
      data-family={rv.family}
      data-hover={node.id === hoverId || undefined}
      aria-pressed={node.id === selectedId}
      style={shown ? undefined : { opacity: 0 }}
      title={ruleHelp(node.rule)}
      onClick={() => onSelect(node)}
      onMouseEnter={() => onHover(node.id)}
      onMouseLeave={() => onHover(null)}
    >
      <FormulaText text={fmt(node.concl)} />
      {hyp && <sup>{rv.label}</sup>}
    </button>
  );
  if (hyp) return conclusion;
  return (
    <div className="inline-flex flex-col items-center" style={{ marginRight: labelRoom }}>
      {node.children.length > 0 && (
        <div className="flex items-end gap-7">
          {node.children.map((c) => <GentzenNode key={c.id} {...props} node={c} />)}
        </div>
      )}
      <div className="pf-line" data-family={rv.family} data-on={node.id === selectedId || undefined} style={shown ? undefined : { opacity: 0 }}>
        <Rule rule={node.rule}>{discharged.length > 0 && <sup>{discharged.join(",")}</sup>}</Rule>
      </div>
      {conclusion}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Outline view (Plan)
// ---------------------------------------------------------------------------

const OutlineNode: React.FC<{
  node: DerivNode;
  depth: number;
  guide: boolean;
  fmt: (f: string) => string;
  selectedId: number | null;
  onSelect: (n: DerivNode) => void;
  onHover: (id: number | null) => void;
}> = (props) => {
  const { node, depth, guide, fmt, selectedId, onSelect, onHover } = props;
  const active = node.id === selectedId;
  return (
    <div className={depth ? "ml-2 border-l border-(--hz-line) pl-2 @min-[760px]/tl:ml-3 @min-[760px]/tl:pl-3" : ""}>
      <button
        type="button"
        className="pf-row"
        aria-pressed={active}
        onClick={() => onSelect(node)}
        onMouseEnter={() => onHover(node.id)}
        onMouseLeave={() => onHover(null)}
      >
        <Rule rule={node.rule} />
        <span className="tl-mono min-w-0 [overflow-wrap:anywhere]"><FormulaText text={fmt(node.concl)} /></span>
        {node.intro.map((i) => <span key={i} className="tl-small tl-mono" title="Nouvelle hypothèse">+{i.split(" : ")[0]}</span>)}
        {guide && active && readable(node.concl) && <span className="tl-small basis-full">{readable(node.concl)}</span>}
      </button>
      {node.children.map((c) => <OutlineNode key={c.id} {...props} node={c} depth={depth + 1} />)}
    </div>
  );
};

// ---------------------------------------------------------------------------
// The selected step: what is known, what is to prove
// ---------------------------------------------------------------------------

const GoalPanel: React.FC<{
  node: DerivNode;
  guide: boolean;
  theorem: PouleTheorem;
  fmt: (f: string) => string;
  types: Set<string>;
  facts: ReturnType<typeof globalFacts>;
  theorems: readonly PouleTheorem[];
  onSelect: (n: DerivNode) => void;
}> = ({ node, guide, theorem, fmt, types, facts, theorems, onSelect }) => {
  const { vars, hyps } = contextOf(node, types);

  // From the conclusion up to this step
  const trail = useMemo(() => {
    const chain: DerivNode[] = [];
    let cur: DerivNode | null = node;
    while (cur) {
      chain.unshift(cur);
      cur = cur.parent;
    }
    return chain;
  }, [node]);

  const idx = facts.findIndex((f) => f.kind === "theorem" && f.name === theorem.name);
  const proved = new Set(theorems.filter((t) => t.ok && t.name).map((t) => t.name!));
  const globals = (idx < 0 ? facts : facts.slice(0, idx)).filter((f) => f.kind === "axiom" || proved.has(f.name));
  const split = (s: string) => [s.slice(0, s.indexOf(" : ")), s.slice(s.indexOf(" : ") + 3)] as const;

  return (
    <aside className="pf-step" aria-label="Étape choisie">
      <section>
        <h3>{ruleName(node.rule)}</h3>
        {guide && <p className="tl-muted">{ruleHelp(node.rule).replace(`${ruleName(node.rule)} — `, "")}</p>}
        {trail.length > 1 && (
          <nav className="flex flex-wrap items-center" aria-label="Chemin depuis la conclusion">
            {trail.map((step, i) => (
              <React.Fragment key={step.id}>
                {i > 0 && <ChevronRight size={13} className="tl-dim" aria-hidden />}
                <button type="button" className="pf-crumb" aria-current={i === trail.length - 1 || undefined} title={ruleName(step.rule)} onClick={() => onSelect(step)}>{ruleView(step.rule).label}</button>
              </React.Fragment>
            ))}
          </nav>
        )}
      </section>

      <section>
        <h3>Ce que l’on sait</h3>
        {vars.length === 0 && hyps.length === 0 && <p className="tl-small">Aucune hypothèse à cette étape.</p>}
        <ul className="tl-mono grid gap-1">
          {vars.map((v) => {
            const [n, t] = split(v);
            return <li key={v} title={`${n} est un objet quelconque de type ${t}`}><span className="text-(--hz-code-blue)">{n}</span> <span className="tl-dim">:</span> {t}</li>;
          })}
          {hyps.map((h) => {
            const [n, f] = split(h);
            return <li key={h} title={readable(f)}><span className="text-(--hz-accent)">{n}</span> <span className="tl-dim">:</span> <FormulaText text={fmt(f)} /></li>;
          })}
        </ul>
        {globals.length > 0 && (
          <details>
            <summary>{globals.length} axiome{globals.length > 1 ? "s" : ""} ou théorème{globals.length > 1 ? "s" : ""} utilisable{globals.length > 1 ? "s" : ""}</summary>
            <ul className="tl-mono mt-1.5 grid gap-1">
              {globals.map((g) => <li key={g.name} title={readable(g.statement)}><span className={g.kind === "axiom" ? "tl-warn" : "tl-ok"}>{g.name}</span> <span className="tl-dim">:</span> <FormulaText text={fmt(g.statement)} /></li>)}
            </ul>
          </details>
        )}
      </section>

      <section>
        <h3>À prouver</h3>
        <p className="tl-out">{<FormulaText text={fmt(node.concl)} />}</p>
        {guide && readable(node.concl) && <p className="tl-muted">{readable(node.concl)}</p>}
      </section>

      {(node.children.length > 0 || node.parent) && (
        <section>
          {node.children.length > 0 && <h3>Obtenu à partir de</h3>}
          {node.children.map((c) => (
            <button key={c.id} type="button" className="pf-row" onClick={() => onSelect(c)}><Rule rule={c.rule} arg={false} /><span className="tl-mono tl-cut tl-grow text-left"><FormulaText text={fmt(c.concl)} /></span></button>
          ))}
          {node.parent && <button type="button" className="pf-row" onClick={() => onSelect(node.parent!)}><span className="tl-small">Sert ensuite à :</span> {ruleName(node.parent.rule)}</button>}
        </section>
      )}
    </aside>
  );
};

const readable = (f: string) => {
  const ast = parseFormula(f);
  return ast ? describeFormula(ast) : "";
};

const Help: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div className="tl-page !max-w-2xl">
    <section className="tl-section">
      <h2>Une preuve, vérifiée ligne par ligne</h2>
      <ol className="grid list-decimal gap-2 pl-5 text-(--hz-muted)">
        <li>Dans le code, énoncez ce que vous voulez prouver : <code className="text-(--hz-ink)">theorem nom : formule = preuve</code></li>
        <li>Construisez la preuve avec les règles. L’onglet Règles donne un modèle pour chacune, et le guide propose la prochaine étape.</li>
        <li>Lisez le résultat : l’arbre montre chaque étape, le récit la raconte en français. Un clic retrouve l’étape dans le code.</li>
      </ol>
    </section>
    <section className="tl-section">
      <h3>Les symboles</h3>
      <ul className="tl-form-2 !gap-x-6 !gap-y-1">
        {POULE_SYMBOLS.map((sy) => (
          <li key={sy.sym} className="tl-row"><span className="tl-mono w-6 text-(--hz-accent)">{sy.sym}</span><span className="tl-grow">{sy.reading}</span><code className="tl-dim">{sy.ascii}</code></li>
        ))}
      </ul>
    </section>
    <div><button type="button" className="hz-btn" onClick={onClose}>Voir la preuve</button></div>
  </div>
);

// ---------------------------------------------------------------------------
// The rules, with a snippet for each
// ---------------------------------------------------------------------------

const RulesPanel: React.FC<{ onInsert: (snippet: string) => void }> = ({ onInsert }) => {
  const [family, setFamily] = useState<"all" | "intro" | "elim">("all");
  const isIntro = (rule: string) => rule.endsWith("I") || rule === "Ax" || rule === "Refl";
  return (
    <div className="tl-page !gap-3">
      <div className="tl-between">
        <p className="tl-small">« Insérer » place le modèle là où se trouve le curseur dans le code.</p>
        <Segmented label="Famille" value={family} onChange={setFamily} options={[{ value: "all", label: "Toutes" }, { value: "intro", label: "Construire" }, { value: "elim", label: "Utiliser" }]} />
      </div>
      <ul className="tl-list tl-lines">
        {POULE_RULES.filter((r) => family === "all" || (family === "intro") === isIntro(r.rule)).map((r) => (
          <li key={r.rule} className="!items-start !gap-3 py-3">
            <span className="pf-rule w-12 shrink-0" data-family={isIntro(r.rule) ? "intro" : "elim"}>{r.rule}</span>
            <div className="tl-grow grid gap-1">
              <strong className="font-medium">{r.name}</strong>
              <code className="whitespace-pre-wrap text-(--hz-muted)">{r.syntax}</code>
              <span className="tl-small">prouve <FormulaText text={r.proves} className="tl-mono" />, à partir de {r.from}</span>
            </div>
            <button type="button" className="hz-btn" onClick={() => onInsert(r.snippet)}>Insérer</button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const Rejected: React.FC<{
  theorem: PouleTheorem;
  guide: boolean;
  fmt: (f: string) => string;
  statement: string | null;
  onInsert: (snippet: string) => void;
  onJump: () => void;
}> = ({ theorem, guide, fmt, statement, onInsert, onJump }) => {
  const message = theorem.message ?? "";
  const hint = guide ? explainError(message) : "";
  const goal = statement && parseFormula(statement) ? statement : null;
  const steps = guide && goal ? suggestSteps(goal, []) : [];
  return (
    <div className="tl-page !max-w-2xl">
      <section className="tl-section">
        <h2>{theorem.name ? `« ${theorem.name} » n’est pas prouvé` : "Cette vérification est refusée"}</h2>
        <pre className="tl-out">{translateError(message)}</pre>
        {hint && <p className="tl-muted">{hint}</p>}
        {theorem.errorLoc && <div><button type="button" className="hz-btn" onClick={onJump}>Aller à la ligne {theorem.errorLoc.line}</button></div>}
        {translateError(message) !== message && <details><summary>Message d’origine</summary><pre className="tl-out mt-2">{message}</pre></details>}
      </section>
      {guide && goal && (
        <section className="tl-section">
          <h3>À prouver</h3>
          <p className="tl-out"><FormulaText text={fmt(goal)} /></p>
          <p className="tl-muted">{describeFormula(parseFormula(goal)!)}</p>
        </section>
      )}
      {steps.length > 0 && (
        <section className="tl-section">
          <h3>Par où commencer</h3>
          <ul className="tl-list tl-lines">
            {steps.map((st, i) => (
              <li key={i} className="!items-start !gap-3 py-2.5">
                <span className="pf-rule w-10 shrink-0" data-family="intro">{st.rule}</span>
                <span className="tl-grow">{st.text}{st.snippet && <code className="mt-1 block whitespace-pre-wrap text-(--hz-muted)">{st.snippet}</code>}</span>
                {st.snippet && <button type="button" className="hz-btn" onClick={() => onInsert(st.snippet!)}>Insérer</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

const InstallButton: React.FC<{ installing: boolean; onClick: () => void; label: string }> = ({ installing, onClick, label }) => (
  <button type="button" className="hz-btn" disabled={installing} onClick={onClick}>
    {installing ? <Loader2 size={15} className="tl-spin" /> : <Download size={15} />}{installing ? "Installation…" : label}
  </button>
);
