import { screenToElement } from "../../core/spatial-pointer.ts";
import { Effect } from "effect";
import { Box, MonitorCog, Mouse } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { domButtonToLinux, domCodeToLinux } from "unkernel";
import {
  appRuntime,
  SettingsService,
  useSubscriptionRef,
  VmService,
} from "../../core/runtime.ts";
import {
  DEFAULT_UNKERNEL_CONFIG,
  type FbScalingMode,
} from "../../core/schema.ts";
import { WebGpuFb0Renderer } from "../../gpu/webgpu-fb0.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { Empty, IconButton, Popover, Segmented } from "./shared/tool.tsx";

/** What Linux draws in 3D without a window of its own (kmscube, a game in full screen), with the mouse and the keyboard. */
export const GlViewportWindow: React.FC<{ windowFocused?: boolean }> = ({
  windowFocused = true,
}) => {
  const cfg = useSubscriptionRef(
    Effect.map(SettingsService, (s) => s.configRef),
    DEFAULT_UNKERNEL_CONFIG,
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGpuFb0Renderer | null>(null);
  const stageRef = useRef<{
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  } | null>(null);
  const heldKeysRef = useRef<Set<number>>(new Set());

  const [captured, setCaptured] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [backend, setBackend] = useState<"webgpu" | "canvas2d">("canvas2d");
  const [res, setRes] = useState<{
    w: number;
    h: number;
    kind: "3d-gl" | "fb0";
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let raf = 0;

    const renderer = new WebGpuFb0Renderer(canvas, cfg.fbScaling);
    rendererRef.current = renderer;
    void renderer.init(cfg.webgpuFb0).then((b) => {
      if (!disposed) setBackend(b);
    });

    const tick = () => {
      if (disposed) return;
      const vm = appRuntime.runSync(
        Effect.map(VmService, (v) => v.getHandle()),
      );
      if (vm) {
        const gpu = vm.gl?.gpu;
        const scanout = gpu?.scanout;
        if (gpu && scanout && scanout.width > 0 && scanout.height > 0) {
          if (!stageRef.current) {
            const c = document.createElement("canvas");
            stageRef.current = { canvas: c, ctx: c.getContext("2d")! };
          }
          const st = stageRef.current;
          if (
            st.canvas.width !== scanout.width ||
            st.canvas.height !== scanout.height
          ) {
            st.canvas.width = scanout.width;
            st.canvas.height = scanout.height;
          }
          if (gpu.drawFrame(st.ctx) !== null) {
            renderer.presentSource(st.canvas, scanout.width, scanout.height);
            setRes((prev) =>
              prev?.kind === "3d-gl" &&
              prev.w === scanout.width &&
              prev.h === scanout.height
                ? prev
                : { w: scanout.width, h: scanout.height, kind: "3d-gl" },
            );
            raf = requestAnimationFrame(tick);
            return;
          }
        }

        const frame = vm.frame();
        if (frame && frame.data.byteLength > 0) {
          renderer.present(frame.data, frame.width, frame.height);
          setRes((prev) =>
            prev?.kind === "fb0" &&
            prev.w === frame.width &&
            prev.h === frame.height
              ? prev
              : { w: frame.width, h: frame.height, kind: "fb0" },
          );
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [cfg.webgpuFb0]);

  useEffect(() => {
    rendererRef.current?.setScaling(cfg.fbScaling);
  }, [cfg.fbScaling]);

  useEffect(() => {
    const onLock = () => {
      const locked = document.pointerLockElement === canvasRef.current;
      setPointerLocked(locked);
      if (locked) setCaptured(true);
    };
    document.addEventListener("pointerlockchange", onLock);
    return () => document.removeEventListener("pointerlockchange", onLock);
  }, []);

  useEffect(() => {
    if (!windowFocused && captured) setCaptured(false);
  }, [windowFocused, captured]);

  useEffect(() => {
    if (!captured || !windowFocused) return;
    const releaseAll = () => {
      const vm = appRuntime.runSync(
        Effect.map(VmService, (v) => v.getHandle()),
      );
      if (vm?.evdev) {
        for (const c of heldKeysRef.current) vm.evdev.key(c, false);
      }
      heldKeysRef.current.clear();
    };
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      if (down && e.key === "Escape" && e.shiftKey) {
        releaseAll();
        if (document.pointerLockElement) document.exitPointerLock();
        setCaptured(false);
        return;
      }
      const vm = appRuntime.runSync(
        Effect.map(VmService, (v) => v.getHandle()),
      );
      const code = domCodeToLinux(e.code);
      if (vm?.evdev && code) {
        e.preventDefault();
        e.stopPropagation();
        if (down) heldKeysRef.current.add(code);
        else heldKeysRef.current.delete(code);
        vm.evdev.key(code, down);
      }
    };
    const kd = onKey(true);
    const ku = onKey(false);
    window.addEventListener("keydown", kd, { capture: true });
    window.addEventListener("keyup", ku, { capture: true });
    return () => {
      releaseAll();
      window.removeEventListener("keydown", kd, { capture: true });
      window.removeEventListener("keyup", ku, { capture: true });
    };
  }, [captured, windowFocused]);

  const setScaling = (fbScaling: FbScalingMode) => {
    appRuntime.runFork(
      Effect.flatMap(SettingsService, (s) => s.updateConfig({ fbScaling })),
    );
  };

  const moveTo = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const vm = appRuntime.runSync(Effect.map(VmService, (v) => v.getHandle()));
    const c = e.currentTarget;
    if (!vm?.evdev) return;
    if (document.pointerLockElement === c) {
      if (e.movementX || e.movementY) vm.evdev.move(e.movementX, e.movementY);
      return;
    }
    const local = screenToElement(c, e.clientX, e.clientY);
    vm.evdev.moveTo(
      Math.max(0, Math.min(1, local.x / Math.max(1, c.clientWidth))),
      Math.max(0, Math.min(1, local.y / Math.max(1, c.clientHeight))),
    );
  };
  const lockMouse = () => {
    const c = canvasRef.current;
    if (!c) return;
    if (document.pointerLockElement === c) document.exitPointerLock();
    else void Promise.resolve(c.requestPointerLock?.()).catch(() => {});
  };

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <p className="tl-grow tl-cut tl-muted pl-1" aria-live="polite">
          {captured ? "Le clavier va à Linux. Maj + Échap pour le reprendre." : res ? "Cliquez dans l’image pour y jouer." : "En attente d’une image"}
        </p>
        <IconButton label={pointerLocked ? "Rendre la souris" : "Garder la souris dans l’image"} icon={Mouse} on={pointerLocked} disabled={!res} onClick={lockMouse} />
        <Popover label="Affichage" icon={MonitorCog}>
          <div className="tl-form">
            <Segmented
              label="Rendu de l’image"
              value={cfg.fbScaling}
              onChange={setScaling}
              options={[{ value: "crisp", label: "Net" }, { value: "smooth", label: "Lisse" }, { value: "crt", label: "Vieil écran" }]}
            />
            <p className="tl-small">
              {res ? `${res.w} × ${res.h}, ${res.kind === "3d-gl" ? "rendu 3D (VirGL)" : "écran simple (fb0)"}, ` : ""}affiché avec {backend === "webgpu" ? "WebGPU" : "Canvas 2D"}
            </p>
          </div>
        </Popover>
      </div>

      <div className="relative flex min-h-0 flex-1 bg-black">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label="Image de Linux"
          onPointerMove={moveTo}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            moveTo(e);
            setCaptured(true);
            const vm = appRuntime.runSync(
              Effect.map(VmService, (v) => v.getHandle()),
            );
            const btn = domButtonToLinux(e.button);
            if (vm?.evdev && btn) vm.evdev.button(btn, true);
          }}
          onPointerUp={(e) => {
            e.preventDefault();
            const vm = appRuntime.runSync(
              Effect.map(VmService, (v) => v.getHandle()),
            );
            const btn = domButtonToLinux(e.button);
            if (vm?.evdev && btn) vm.evdev.button(btn, false);
          }}
          onWheel={(e) => {
            const vm = appRuntime.runSync(
              Effect.map(VmService, (v) => v.getHandle()),
            );
            if (vm?.evdev && e.deltaY) vm.evdev.wheel(e.deltaY < 0 ? 1 : -1);
          }}
          onContextMenu={(e) => e.preventDefault()}
          className={`h-full w-full cursor-crosshair touch-none object-contain ${res ? "" : "invisible"}`}
        />
        {!res && (
          <div className="absolute inset-0 flex bg-(--hz-app)">
            <Empty icon={Box} title="Rien à montrer pour l’instant" actions={<button type="button" className="hz-btn hz-btn-primary" onClick={() => wmStore.openApp("terminal")}>Ouvrir un terminal</button>}>
              Un programme 3D lancé sans fenêtre apparaît ici, par exemple <code>kmscube</code>. Les autres s’ouvrent dans leur propre fenêtre.
            </Empty>
          </div>
        )}
      </div>
    </div>
  );
};
