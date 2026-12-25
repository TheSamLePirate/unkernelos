/** The machine's own screen (/dev/fb0, KMS), its Linux windows, and how its 3D fares. */
import { Effect } from "effect";
import { AppWindow, MousePointer2, Play, Volume2, VolumeX, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { domButtonToLinux, domCodeToLinux } from "unkernel";
import { appRuntime, SettingsService, useVmState, VmService } from "../../core/runtime.ts";
import type { FbScalingMode } from "../../core/schema.ts";
import { useWaylandDesktop, waylandDesktopManager } from "../../core/wayland-host.ts";
import { WebGpuFb0Renderer } from "../../gpu/webgpu-fb0.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { Button, Row, Section, Segmented } from "./settings/kit.tsx";
import { useConfig } from "./settings/use-config.ts";

type Tab = "screen" | "windows" | "3d";
const SCALINGS: readonly { readonly value: FbScalingMode; readonly label: string }[] = [
  { value: "crisp", label: "Net" },
  { value: "smooth", label: "Lisse" },
  { value: "crt", label: "Cathodique" },
];
/** Says which driver Mesa picked, with what the image has. */
const GL_REPORT =
  'if command -v eglinfo >/dev/null; then eglinfo -B -p gbm 2>&1 || eglinfo -B -p surfaceless 2>&1; else ls -l /dev/dri 2>&1; echo; echo "Pour un rapport complet : sudo apt install mesa-utils"; fi';

const machine = () => appRuntime.runSync(Effect.map(VmService, (v) => v.getHandle()));
const sh = (script: string) => appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (v) => v.execShell(script))));

export const ScreenDisplayApp: React.FC<{ windowFocused?: boolean }> = ({ windowFocused = true }) => {
  const cfg = useConfig();
  const vm = useVmState();
  const linux = useWaylandDesktop();
  const [tab, setTab] = useState<Tab>("screen");
  const [captured, setCaptured] = useState(false);
  const [picture, setPicture] = useState<{ width: number; height: number; gl: boolean } | null>(null);
  const [report, setReport] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGpuFb0Renderer | null>(null);
  const heldKeys = useRef<Set<number>>(new Set());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || tab !== "screen") return;
    let disposed = false;
    let raf = 0;
    let stage: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
    const renderer = new WebGpuFb0Renderer(canvas, cfg.fbScaling);
    rendererRef.current = renderer;
    void renderer.init(cfg.webgpuFb0);
    const show = (width: number, height: number, gl: boolean) =>
      setPicture((p) => (p && p.width === width && p.height === height && p.gl === gl ? p : { width, height, gl }));

    const loop = () => {
      if (disposed) return;
      raf = requestAnimationFrame(loop);
      const handle = machine();
      if (!handle) return;
      // A program that drives the 3D card itself (kmscube, a compositor) comes first.
      const gpu = handle.gl?.gpu;
      const out = gpu?.scanout;
      if (gpu && out && out.width > 0 && out.height > 0) {
        if (!stage) {
          const c = document.createElement("canvas");
          stage = { canvas: c, ctx: c.getContext("2d")! };
        }
        if (stage.canvas.width !== out.width || stage.canvas.height !== out.height) {
          stage.canvas.width = out.width;
          stage.canvas.height = out.height;
        }
        if (gpu.drawFrame(stage.ctx) !== null) {
          renderer.presentSource(stage.canvas, out.width, out.height);
          show(out.width, out.height, true);
          return;
        }
      }
      const frame = handle.frame();
      if (frame && frame.data.byteLength > 0) {
        renderer.present(frame.data, frame.width, frame.height);
        show(frame.width, frame.height, false);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [cfg.webgpuFb0, tab]);

  useEffect(() => {
    rendererRef.current?.setScaling(cfg.fbScaling);
  }, [cfg.fbScaling]);

  useEffect(() => {
    const onLock = () => {
      if (document.pointerLockElement === canvasRef.current && canvasRef.current) setCaptured(true);
    };
    document.addEventListener("pointerlockchange", onLock);
    return () => document.removeEventListener("pointerlockchange", onLock);
  }, []);

  useEffect(() => {
    if (!windowFocused) setCaptured(false);
  }, [windowFocused]);

  // Every key goes to the machine while captured; all are released on the way out.
  useEffect(() => {
    if (!captured || !windowFocused) return;
    const releaseAll = () => {
      for (const code of heldKeys.current) machine()?.evdev?.key(code, false);
      heldKeys.current.clear();
    };
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      if (down && e.key === "Escape" && e.shiftKey) {
        if (document.pointerLockElement) document.exitPointerLock();
        setCaptured(false);
        return;
      }
      const evdev = machine()?.evdev;
      const code = domCodeToLinux(e.code);
      if (!evdev || !code) return;
      e.preventDefault();
      e.stopPropagation();
      if (down) heldKeys.current.add(code);
      else heldKeys.current.delete(code);
      evdev.key(code, down);
    };
    const onDown = onKey(true);
    const onUp = onKey(false);
    const onBlur = () => setCaptured(false);
    window.addEventListener("keydown", onDown, { capture: true });
    window.addEventListener("keyup", onUp, { capture: true });
    window.addEventListener("blur", onBlur);
    return () => {
      releaseAll();
      window.removeEventListener("keydown", onDown, { capture: true });
      window.removeEventListener("keyup", onUp, { capture: true });
      window.removeEventListener("blur", onBlur);
    };
  }, [captured, windowFocused]);

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const evdev = machine()?.evdev;
    if (!evdev) return;
    if (document.pointerLockElement === e.currentTarget) {
      if (e.movementX || e.movementY) evdev.move(e.movementX, e.movementY);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    const unit = (v: number, size: number) => Math.max(0, Math.min(1, v / Math.max(1, size)));
    evdev.moveTo(unit(e.clientX - r.left, r.width), unit(e.clientY - r.top, r.height));
  };
  const onButton = (down: boolean) => (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (down) {
      onPointerMove(e);
      setCaptured(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const button = domButtonToLinux(e.button);
    if (button) machine()?.evdev?.button(button, down);
  };

  const launch = async (command: string, name: string) => {
    setPicture(null);
    const res = await sh(`command -v ${command.split(" ")[0]} >/dev/null || exit 127; ${command} >/tmp/screen-demo.log 2>&1 &`);
    if (res._tag === "Left" || res.right.exitCode === 127) wmStore.pushToast(name, "Ce programme n’est pas dans l’image de la machine.", "warn");
  };
  const askReport = async () => {
    setReport("Lecture…");
    await machine()?.gl?.load().catch(() => {});
    const res = await sh(GL_REPORT);
    setReport(res._tag === "Right" ? res.right.stdout || res.right.stderr : String(res.left));
  };

  const running = vm.phase === "running";
  return (
    <div className="uk">
      <div className="uk-toolbar">
        <Segmented
          label="Vue"
          value={tab}
          onChange={setTab}
          options={[
            { value: "screen", label: "Écran" },
            { value: "windows", label: `Fenêtres${linux.windows.length ? ` (${linux.windows.length})` : ""}` },
            { value: "3d", label: "3D" },
          ]}
        />
        <span className="uk-grow" style={{ flexBasis: 0 }} />
        {tab === "screen" && picture ? (
          <>
            <Segmented
              label="Rendu de l’image"
              value={cfg.fbScaling}
              onChange={(fbScaling) => appRuntime.runFork(Effect.flatMap(SettingsService, (s) => s.updateConfig({ fbScaling })))}
              options={SCALINGS}
            />
            <Button kind="quiet" icon={MousePointer2} aria-label="Capturer la souris (jeux)" title="Capturer la souris (jeux)" onClick={() => void canvasRef.current?.requestPointerLock?.()} />
          </>
        ) : null}
        <Button
          kind="quiet"
          icon={vm.audioMuted ? VolumeX : Volume2}
          aria-pressed={vm.audioMuted}
          aria-label={vm.audioMuted ? "Rétablir le son de la machine" : "Couper le son de la machine"}
          title={vm.audioMuted ? "Rétablir le son de la machine" : "Couper le son de la machine"}
          onClick={() => appRuntime.runFork(Effect.flatMap(VmService, (v) => v.toggleMute()))}
        />
      </div>

      {tab === "screen" ? (
        <>
          <div className="sd-screen">
            <canvas
              ref={canvasRef}
              style={{ touchAction: "none" }}
              onPointerMove={onPointerMove}
              onPointerDown={onButton(true)}
              onPointerUp={onButton(false)}
              onContextMenu={(e) => e.preventDefault()}
              onWheel={(e) => machine()?.evdev?.wheel(e.deltaY > 0 ? -1 : 1)}
            />
            {!picture ? (
              <div className="sd-idle">
                <h2 style={{ fontSize: "var(--hz-text-l, 15px)", fontWeight: 600 }}>{running ? "L’écran est vide" : "La machine n’est pas démarrée"}</h2>
                <p>
                  Les programmes qui dessinent directement sur l’écran de la machine, sans fenêtre, apparaissent ici. Les applications du catalogue, elles,
                  s’ouvrent dans leur propre fenêtre.
                </p>
                <Button icon={Play} disabled={!running} onClick={() => void launch("glimmer", "Glimmer")}>
                  Lancer la démo Glimmer
                </Button>
              </div>
            ) : null}
          </div>
          {picture ? (
            <div className="uk-toolbar uk-small uk-muted" style={{ borderTop: "1px solid var(--hz-line, #ffffff1f)", borderBottom: 0 }}>
              <span className="uk-num">
                {picture.width} × {picture.height}
              </span>
              <span className="uk-grow uk-truncate" style={{ textAlign: "right" }}>
                {captured ? "Clavier capturé. Maj + Échap pour le rendre." : "Cliquez dans l’image pour y taper."}
              </span>
            </div>
          ) : null}
        </>
      ) : null}

      {tab === "windows" ? (
        <div className="uk-scroll uk-pad">
          <Section title="Fenêtres Linux ouvertes" intro="Chaque application graphique de la machine a sa fenêtre sur le bureau.">
            {linux.windows.length === 0 ? (
              <Row
                label="Aucune pour l’instant"
                hint={cfg.distro === "debian" ? "Installez une application, ou lancez-en une depuis un terminal." : "Les fenêtres demandent le système Debian."}
              >
                <Button icon={AppWindow} onClick={() => wmStore.openApp("app-store")}>
                  Ouvrir le catalogue
                </Button>
              </Row>
            ) : null}
            {linux.windows.map((w) => (
              <Row key={w.key} label={w.title} hint={w.appId}>
                <Button onClick={() => wmStore.openWaylandWindow(w.key, w.title, w.appId)}>Afficher</Button>
                <Button kind="quiet" icon={X} aria-label={`Fermer ${w.title}`} title="Fermer" onClick={() => waylandDesktopManager.closeWindow(w.key)} />
              </Row>
            ))}
          </Section>
        </div>
      ) : null}

      {tab === "3d" ? (
        <div className="uk-scroll uk-pad">
          <Section title="Carte graphique" intro="Les programmes de la machine dessinent avec la carte graphique de cet appareil.">
            <Row label="OpenGL" hint={vm.glStatus?.what ?? "Se charge au premier programme qui s’en sert."}>
              <span className="uk-muted">{!cfg.gl ? "Désactivé" : vm.glStatus?.state === "ready" ? "En service" : "En attente"}</span>
            </Row>
            {vm.glStatus?.webgl ? <Row label="Carte de cet appareil" hint={vm.glStatus.webgl} /> : null}
            <Row label="Réglages graphiques">
              <Button onClick={() => wmStore.openApp("settings", { tab: "graphics" })}>Ouvrir</Button>
            </Row>
            <Row label="Rapport OpenGL" hint="Ce que les programmes voient de la carte.">
              <Button disabled={!running} onClick={() => void askReport()}>
                Demander
              </Button>
            </Row>
          </Section>
          {report ? (
            <pre className="uk-log" style={{ marginTop: 12, maxHeight: 420 }}>
              {report}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
