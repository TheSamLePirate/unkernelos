import { ArrowUpRight, Circle, Download, Eraser, Grid3x3, Palette, Pen, Redo2, Square, Trash2, Type, Undo2, type LucideIcon } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { wmStore } from "../../wm/wm-store.ts";
import { askText } from "../horizon/ask.ts";
import { IconButton, Popover } from "./shared/tool.tsx";

type DrawTool = "pen" | "rect" | "circle" | "arrow" | "text" | "eraser";
interface Point { readonly x: number; readonly y: number }
interface DrawElement {
  readonly id: string;
  readonly tool: DrawTool;
  /** A colour, or "ink": the text colour of the current appearance. */
  readonly color: string;
  readonly width: number;
  readonly points: readonly Point[];
  readonly text?: string;
}

const TOOLS: readonly (readonly [DrawTool, LucideIcon, string])[] = [
  ["pen", Pen, "Crayon"],
  ["arrow", ArrowUpRight, "Flèche"],
  ["rect", Square, "Rectangle"],
  ["circle", Circle, "Cercle"],
  ["text", Type, "Texte"],
  ["eraser", Eraser, "Gomme"],
];
const COLORS: readonly (readonly [string, string])[] = [
  ["ink", "Encre"],
  ["#4f93b5", "Bleu"],
  ["#4a9a78", "Vert"],
  ["#d09a3c", "Ocre"],
  ["#cf5f4c", "Rouge"],
  ["#8a78c2", "Violet"],
];
const SAVED = "unkernel:whiteboard:v1";

const load = (): DrawElement[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SAVED) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const paint = (ctx: CanvasRenderingContext2D, el: DrawElement, ink: string): void => {
  const a = el.points[0];
  const b = el.points.at(-1);
  if (!a || !b) return;
  ctx.globalCompositeOperation = el.tool === "eraser" ? "destination-out" : "source-over";
  ctx.strokeStyle = ctx.fillStyle = el.color === "ink" ? ink : el.color;
  ctx.lineWidth = el.tool === "eraser" ? el.width * 5 : el.width;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  if (el.tool === "text") {
    ctx.font = `600 ${14 + el.width * 2}px Inter, sans-serif`;
    ctx.fillText(el.text ?? "", a.x, a.y);
    return;
  }
  if (el.tool === "rect") ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
  else if (el.tool === "circle") ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2);
  else if (el.tool === "arrow") {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const head = 10 + el.width * 2;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(angle - 0.45), b.y - head * Math.sin(angle - 0.45));
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(angle + 0.45), b.y - head * Math.sin(angle + 0.45));
  } else {
    // Through the middles, so that a quick line stays round.
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < el.points.length - 1; i++) {
      const p = el.points[i]!;
      const q = el.points[i + 1]!;
      ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
    }
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
};

export const WhiteboardApp: React.FC = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<DrawTool>("pen");
  const [color, setColor] = useState("ink");
  const [width, setWidth] = useState(3);
  const [grid, setGrid] = useState(true);
  const [elements, setElements] = useState<DrawElement[]>(load);
  /** What "undo" and "redo" return to. */
  const [past, setPast] = useState<DrawElement[][]>([]);
  const [future, setFuture] = useState<DrawElement[][]>([]);
  const drawing = useRef<DrawElement | null>(null);

  const change = (next: DrawElement[]) => {
    setPast([...past.slice(-60), elements]);
    setFuture([]);
    setElements(next);
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setFuture([...future, elements]);
    setElements(last);
  };
  const redo = () => {
    const next = future.at(-1);
    if (!next) return;
    setFuture(future.slice(0, -1));
    setPast([...past, elements]);
    setElements(next);
  };

  const draw = () => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(el.clientWidth * ratio));
    const h = Math.max(1, Math.floor(el.clientHeight * ratio));
    if (el.width !== w || el.height !== h) {
      el.width = w;
      el.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, w, h);
    ctx.scale(ratio, ratio);
    const ink = getComputedStyle(el).color;
    for (const item of elements) paint(ctx, item, ink);
    if (drawing.current) paint(ctx, drawing.current, ink);
  };
  const latest = useRef(draw);
  latest.current = draw;

  useEffect(() => {
    draw();
    try {
      localStorage.setItem(SAVED, JSON.stringify(elements));
    } catch {
      // Storage is full: the drawing stays on screen, and can be exported.
    }
  }, [elements]);
  useEffect(() => {
    const redraw = () => latest.current();
    const size = new ResizeObserver(redraw);
    size.observe(canvas.current!);
    const appearance = new MutationObserver(redraw);
    appearance.observe(document.documentElement, { attributeFilter: ["data-horizon-appearance"] });
    return () => {
      size.disconnect();
      appearance.disconnect();
    };
  }, []);

  const at = (e: React.PointerEvent | PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect();
    // The window may be shown smaller than its real size.
    const zoom = r.width / canvas.current!.clientWidth || 1;
    return { x: Math.round(((e.clientX - r.left) / zoom) * 10) / 10, y: Math.round(((e.clientY - r.top) / zoom) * 10) / 10 };
  };
  const down = async (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const p = at(e);
    const item: DrawElement = { id: crypto.randomUUID(), tool, color, width, points: [p] };
    if (tool === "text") {
      const text = await askText({ title: "Écrire sur le tableau", action: "Placer" });
      if (text?.trim()) change([...elements, { ...item, text: text.trim() }]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = item;
    draw();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const item = drawing.current;
    if (!item || !e.isPrimary) return;
    const free = item.tool === "pen" || item.tool === "eraser";
    const steps = free ? e.nativeEvent.getCoalescedEvents?.() ?? [] : [];
    const added = steps.length ? steps.map(at) : [at(e)];
    drawing.current = { ...item, points: free ? [...item.points, ...added] : [item.points[0]!, added.at(-1)!] };
    draw();
  };
  const up = () => {
    const item = drawing.current;
    drawing.current = null;
    if (item) change([...elements, item]);
  };

  const exportPng = () => {
    const from = canvas.current!;
    const out = document.createElement("canvas");
    out.width = from.width;
    out.height = from.height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = getComputedStyle(from).getPropertyValue("--hz-app-well");
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(from, 0, 0);
    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `tableau-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    wmStore.pushToast("Image enregistrée", "Le tableau est dans vos téléchargements.", "success");
  };

  const style = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex" role="group" aria-label="Couleur">
        {COLORS.map(([value, name]) => (
          <button key={value} type="button" className="wb-color" aria-label={name} title={name} aria-pressed={color === value} onClick={() => setColor(value)}>
            <span style={{ background: value === "ink" ? "var(--hz-ink)" : value }} />
          </button>
        ))}
      </div>
      <input className="!w-24" type="range" min={1} max={12} value={width} aria-label="Épaisseur du trait" title="Épaisseur du trait" onChange={(e) => setWidth(Number(e.target.value))} />
    </div>
  );

  return (
    <div
      className="tl hz-app select-none"
      onKeyDown={(e) => {
        if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
        e.preventDefault();
        (e.shiftKey ? redo : undo)();
      }}
    >
      <div className="tl-bar justify-between @max-[520px]/tl:flex-wrap">
        <div className="flex" role="group" aria-label="Outil">
          {TOOLS.map(([id, icon, label]) => <IconButton key={id} label={label} icon={icon} on={tool === id} onClick={() => setTool(id)} />)}
          <span className="tl-narrow"><Popover label="Couleur et épaisseur" icon={Palette}>{style}</Popover></span>
        </div>
        <div className="tl-wide">{style}</div>
        <div className="flex">
          <IconButton label="Annuler (Ctrl+Z)" icon={Undo2} disabled={!past.length} onClick={undo} />
          <IconButton label="Rétablir (Ctrl+Maj+Z)" icon={Redo2} disabled={!future.length} onClick={redo} />
          <IconButton label="Tout effacer" icon={Trash2} disabled={!elements.length} onClick={() => change([])} />
          <IconButton label="Grille" icon={Grid3x3} on={grid} onClick={() => setGrid(!grid)} />
          <IconButton label="Enregistrer en image" icon={Download} disabled={!elements.length} onClick={exportPng} />
        </div>
      </div>
      <div className="wb-board" data-grid={grid || undefined}>
        <canvas ref={canvas} tabIndex={0} aria-label="Tableau : dessinez ici" onPointerDown={(e) => void down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        {!elements.length && <p>Dessinez ici, au doigt ou à la souris. Le tableau est gardé dans ce navigateur.</p>}
      </div>
    </div>
  );
};
