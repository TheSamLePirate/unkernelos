import {
  useAppSurface,
  useSurfaceRevision,
} from "../../core/app-surface-registry.tsx";
import { Maximize2, Minimize2, Pause, Play, Square } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { IconButton, Note, PaneSwitch, Segmented, Tabs } from "./shared/tool.tsx";

interface ShaderPreset {
  readonly id: string;
  readonly name: string;
  readonly wgslBody: string;
}

const SHADER_PRESETS: readonly ShaderPreset[] = [
  {
    id: "nebula",
    name: "Nébuleuse",
    wgslBody: `fn shade(uv: vec2<f32>, t: f32, mouse: vec2<f32>) -> vec3<f32> {
  var p = (uv - 0.5) * 3.0;
  p += (mouse - 0.5) * 0.8;
  var acc = 0.0;
  for (var i = 1; i < 6; i++) {
    let fi = f32(i);
    p.x += 0.35 / fi * sin(fi * p.y + t * 0.9 + fi);
    p.y += 0.35 / fi * cos(fi * p.x - t * 0.8 + fi * 1.4);
    acc += sin(p.x + p.y);
  }
  let r = 0.5 + 0.5 * sin(acc * 0.6 + t + 0.0);
  let g = 0.5 + 0.5 * sin(acc * 0.6 + t + 2.1);
  let b = 0.5 + 0.5 * sin(acc * 0.6 + t + 4.2);
  return vec3<f32>(r * 0.85, g * 0.65, b * 1.05);
}`,
  },
  {
    id: "rings",
    name: "Tunnel",
    wgslBody: `fn shade(uv: vec2<f32>, t: f32, mouse: vec2<f32>) -> vec3<f32> {
  let p = (uv - mouse) * 2.4;
  let r = length(p);
  let a = atan2(p.y, p.x);
  let ring = sin(12.0 / max(r, 0.06) - t * 4.0);
  let spokes = sin(a * 8.0 + t * 1.5);
  let glow = exp(-r * 1.6);
  var col = vec3<f32>(0.05, 0.04, 0.12);
  col += vec3<f32>(0.95, 0.18, 0.58) * smoothstep(0.2, 0.95, ring) * 0.65;
  col += vec3<f32>(0.10, 0.85, 0.98) * smoothstep(0.3, 0.95, spokes * ring) * 0.55;
  col += vec3<f32>(0.6, 0.4, 1.0) * glow * 0.6;
  return col;
}`,
  },
  {
    id: "mandel",
    name: "Fractale",
    wgslBody: `fn shade(uv: vec2<f32>, t: f32, mouse: vec2<f32>) -> vec3<f32> {
  let zoom = pow(1.4, 1.0 + 3.0 * (0.5 + 0.5 * sin(t * 0.35)));
  let center = vec2<f32>(-0.745, 0.186) + (mouse - 0.5) * 0.08;
  let c = center + (uv - 0.5) * (2.6 / zoom);
  var z = vec2<f32>(0.0, 0.0);
  var iter = 0.0;
  for (var i = 0; i < 64; i++) {
    if (dot(z, z) > 4.0) { break; }
    z = vec2<f32>(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    iter += 1.0;
  }
  let v = iter / 64.0;
  if (iter >= 63.5) { return vec3<f32>(0.02, 0.02, 0.05); }
  return 0.5 + 0.5 * cos(6.2831 * (v * 2.5 + vec3<f32>(0.0, 0.33, 0.67) + t * 0.1));
}`,
  },
  {
    id: "crystal",
    name: "Cristal liquide",
    wgslBody: `fn shade(uv: vec2<f32>, t: f32, mouse: vec2<f32>) -> vec3<f32> {
  let p = uv * 6.0;
  let w1 = sin(p.x + sin(p.y + t));
  let w2 = cos(p.y * 1.3 - cos(p.x * 1.1 - t * 0.7));
  let w3 = sin(length(uv - mouse) * 14.0 - t * 3.0);
  let k = (w1 + w2 + w3) / 3.0;
  let c1 = vec3<f32>(0.08, 0.12, 0.28);
  let c2 = vec3<f32>(0.22, 0.80, 0.96);
  let c3 = vec3<f32>(0.76, 0.32, 0.96);
  return mix(mix(c1, c2, 0.5 + 0.5 * k), c3, smoothstep(0.2, 0.9, abs(w3)));
}`,
  },
];

function wrapWgsl(body: string): string {
  return `struct U { time: f32, w: f32, h: f32, mx: f32, my: f32, pad0: f32, pad1: f32, pad2: f32 };
@group(0) @binding(0) var<uniform> u: U;
struct V { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var p = array<vec2<f32>, 3>(vec2(-1.0, -3.0), vec2(-1.0, 1.0), vec2(3.0, 1.0));
  var o: V;
  o.pos = vec4<f32>(p[i], 0.0, 1.0);
  o.uv = p[i] * 0.5 + 0.5;
  return o;
}
${body}
@fragment fn fs(in: V) -> @location(0) vec4<f32> {
  let aspect = u.w / max(u.h, 1.0);
  let uv = vec2<f32>((in.uv.x - 0.5) * aspect + 0.5, 1.0 - in.uv.y);
  let col = shade(uv, u.time, vec2<f32>(u.mx, u.my));
  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}`;
}

/** Lines of wrapWgsl before the code of the person. */
const PRELUDE_LINES = wrapWgsl("\u0000").split("\u0000")[0]!.split("\n").length - 1;

const WAVES = [
  { value: "sine", label: "Douce" },
  { value: "triangle", label: "Ronde" },
  { value: "sawtooth", label: "Vive" },
  { value: "square", label: "Rétro" },
] as const;

const SYNTH_KEYS: readonly {
  note: string;
  freq: number;
  key: string;
  black?: boolean;
}[] = [
  { note: "C4", freq: 261.63, key: "a" },
  { note: "C#4", freq: 277.18, key: "w", black: true },
  { note: "D4", freq: 293.66, key: "s" },
  { note: "D#4", freq: 311.13, key: "e", black: true },
  { note: "E4", freq: 329.63, key: "d" },
  { note: "F4", freq: 349.23, key: "f" },
  { note: "F#4", freq: 369.99, key: "t", black: true },
  { note: "G4", freq: 392.0, key: "g" },
  { note: "G#4", freq: 415.3, key: "y", black: true },
  { note: "A4", freq: 440.0, key: "h" },
  { note: "A#4", freq: 466.16, key: "u", black: true },
  { note: "B4", freq: 493.88, key: "j" },
  { note: "C5", freq: 523.25, key: "k" },
];

export const ShaderSynthApp: React.FC = () => {
  const [mode, setMode] = useState<"shader" | "synth">("shader");
  const [pane, setPane] = useState<"list" | "detail">("detail");
  const [large, setLarge] = useState(false);

  // Shader state
  const [presetId, setPresetId] = useState(SHADER_PRESETS[0]!.id);
  const [code, setCode] = useState(SHADER_PRESETS[0]!.wgslBody);
  const [shaderErr, setShaderErr] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1.0);
  const [fps, setFps] = useState(0);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const simulationTime = useRef(0);
  const revision = useSurfaceRevision(
    presetId,
    code,
    speed,
    paused,
    mode,
    shaderErr,
  );
  useAppSurface({
    document: "shader:" + presetId,
    dock: {
      label: paused ? "Reprendre le shader" : "Mettre le shader en pause",
      glyph: paused ? "play" : "pause",
      value: presetId,
      detail: paused ? "En pause" : "Shader en direct",
      primaryAction: paused ? "resume" : "pause",
    },
    revision,
    status: shaderErr ? "disconnected" : paused ? "paused" : "live",
    state: {
      preset: presetId,
      speed,
      paused,
      mode,
      error: shaderErr,
      time: simulationTime.current,
    },
    actions: {
      pause: {
        label: "Mettre le shader en pause",
        run: () => {
          setPaused(true);
          return { paused: true };
        },
      },
      resume: {
        label: "Reprendre le shader",
        run: () => {
          setPaused(false);
          return { paused: false };
        },
      },
      preset: {
        label: "Changer d’effet",
        run: (args) => {
          const p = SHADER_PRESETS.find((p) => p.id === args.id);
          if (!p) throw new Error("Effet inconnu");
          setPresetId(p.id);
          setCode(p.wgslBody);
          return { preset: p.id };
        },
      },
    },
  });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef({ x: 0.5, y: 0.5 });
  const speedRef = useRef(1.0);
  speedRef.current = speed;

  // Synth state
  const [waveform, setWaveform] = useState<OscillatorType>("sawtooth");
  const [cutoff, setCutoff] = useState(2400);
  const [release, setRelease] = useState(0.45);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [arpPlaying, setArpPlaying] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  useEffect(() => () => void audioCtxRef.current?.close(), []);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement>(null);

  // Live WebGPU Shader Runner
  useEffect(() => {
    if (mode !== "shader") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let raf = 0;
    let device: GPUDevice | null = null;

    const run = async () => {
      if (!navigator.gpu) {
        setShaderErr("Ce navigateur ne sait pas dessiner avec la carte graphique (WebGPU).");
        return;
      }
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter || disposed) return;
        device = await adapter.requestDevice();
        if (disposed) {
          device.destroy();
          return;
        }
        const ctx = canvas.getContext("webgpu");
        if (!ctx) return;
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: "opaque" });

        const module = device.createShaderModule({ code: wrapWgsl(code) });
        const info = await module.getCompilationInfo();
        const errs = info.messages.filter((m) => m.type === "error");
        if (errs.length > 0) {
          setShaderErr(
            errs.map((e) => `Ligne ${Math.max(1, e.lineNum - PRELUDE_LINES)} : ${e.message}`).join("\n"),
          );
          return;
        }
        setShaderErr(null);

        const pipeline = device.createRenderPipeline({
          layout: "auto",
          vertex: { module, entryPoint: "vs" },
          fragment: { module, entryPoint: "fs", targets: [{ format }] },
          primitive: { topology: "triangle-list" },
        });
        const uBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const bg = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: uBuf } }],
        });

        let simTime = simulationTime.current;
        let lastTs = performance.now();
        let frames = 0;
        let fpsStamp = lastTs;

        const tick = () => {
          if (disposed || !device) return;
          const now = performance.now();
          const dt = (now - lastTs) / 1000;
          lastTs = now;
          if (!pausedRef.current) simTime += dt * speedRef.current;
          simulationTime.current = simTime;

          const rect = canvas.getBoundingClientRect();
          const w = Math.max(
            1,
            Math.floor(rect.width * Math.min(window.devicePixelRatio || 1, 2)),
          );
          const h = Math.max(
            1,
            Math.floor(rect.height * Math.min(window.devicePixelRatio || 1, 2)),
          );
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }

          device.queue.writeBuffer(
            uBuf,
            0,
            new Float32Array([
              simTime,
              w,
              h,
              mouseRef.current.x,
              mouseRef.current.y,
              0,
              0,
              0,
            ]),
          );
          const enc = device.createCommandEncoder();
          const pass = enc.beginRenderPass({
            colorAttachments: [
              {
                view: ctx.getCurrentTexture().createView(),
                clearValue: { r: 0, g: 0, b: 0, a: 1 },
                loadOp: "clear",
                storeOp: "store",
              },
            ],
          });
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bg);
          pass.draw(3);
          pass.end();
          device.queue.submit([enc.finish()]);

          frames++;
          if (now - fpsStamp >= 1000) {
            setFps(Math.round((frames * 1000) / (now - fpsStamp)));
            frames = 0;
            fpsStamp = now;
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        setShaderErr(e instanceof Error ? e.message : String(e));
      }
    };
    void run();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      device?.destroy();
    };
  }, [mode, code]);

  // Synth audio trigger
  const ensureAudio = () => {
    if (!audioCtxRef.current) {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
    }
    if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume();
    }
    return { ctx: audioCtxRef.current, analyser: analyserRef.current! };
  };

  const triggerNote = (freq: number, noteName: string) => {
    const { ctx, analyser } = ensureAudio();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = waveform;
    osc.frequency.setValueAtTime(freq, now);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff, now);
    filter.Q.setValueAtTime(4.5, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + release + 0.05);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(analyser);
    osc.start(now);
    osc.stop(now + release + 0.08);
    setActiveNote(noteName);
    setTimeout(
      () => setActiveNote((cur) => (cur === noteName ? null : cur)),
      180,
    );
  };

  // Arpeggiator
  useEffect(() => {
    if (!arpPlaying || mode !== "synth") return;
    const pattern = [0, 4, 7, 12, 7, 4, 2, 7];
    let step = 0;
    const id = setInterval(() => {
      const k = SYNTH_KEYS[pattern[step % pattern.length]!]!;
      triggerNote(k.freq, k.note);
      step++;
    }, 185);
    return () => clearInterval(id);
  }, [arpPlaying, mode, waveform, cutoff, release]);

  // Computer keyboard playback (A W S E D F T G Y H U J K)
  useEffect(() => {
    if (mode !== "synth") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      // Another app may be listening to the same keys.
      const from = e.target as Node;
      if (from !== document.body && !rootRef.current?.contains(from)) return;
      const found = SYNTH_KEYS.find((k) => k.key === e.key.toLowerCase());
      if (found) triggerNote(found.freq, found.note);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, waveform, cutoff, release]);

  // Oscilloscope draw loop
  useEffect(() => {
    if (mode !== "synth") return;
    const canvas = scopeCanvasRef.current;
    if (!canvas) return;
    let raf = 0;
    const ctx2d = canvas.getContext("2d");
    const draw = () => {
      if (!ctx2d) return;
      const w = (canvas.width = canvas.clientWidth * 2 || 600);
      const h = (canvas.height = canvas.clientHeight * 2 || 200);
      const ink = getComputedStyle(canvas);
      ctx2d.fillStyle = ink.getPropertyValue("--hz-app-well") || "#0b1419";
      ctx2d.fillRect(0, 0, w, h);

      ctx2d.strokeStyle = ink.getPropertyValue("--hz-line") || "#ffffff1f";
      ctx2d.beginPath();
      ctx2d.moveTo(0, h / 2);
      ctx2d.lineTo(w, h / 2);
      ctx2d.stroke();

      const analyser = analyserRef.current;
      if (analyser) {
        const buf = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteTimeDomainData(buf);
        ctx2d.strokeStyle = ink.color;
        ctx2d.lineWidth = 3;
        ctx2d.beginPath();
        const slice = w / buf.length;
        for (let i = 0; i < buf.length; i++) {
          const v = buf[i]! / 128.0;
          const y = (v * h) / 2;
          if (i === 0) ctx2d.moveTo(0, y);
          else ctx2d.lineTo(i * slice, y);
        }
        ctx2d.stroke();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  return (
    <div className="tl hz-app" ref={rootRef}>
      <div className="tl-bar">
        <Tabs label="Atelier" className="tl-grow" value={mode} onChange={setMode} tabs={[{ id: "shader", label: "Images" }, { id: "synth", label: "Sons" }]} />
        {mode === "shader" && (
          <>
            <span className="tl-tag tl-num tl-wide" title="Images calculées par seconde">{paused ? "En pause" : `${fps} images/s`}</span>
            <IconButton className="tl-wide" label={large ? "Montrer le code" : "Agrandir l’image"} icon={large ? Minimize2 : Maximize2} onClick={() => setLarge(!large)} />
            <button type="button" className="hz-btn" onClick={() => setPaused((p) => !p)}>{paused ? <Play size={15} /> : <Pause size={15} />}{paused ? "Reprendre" : "Pause"}</button>
          </>
        )}
      </div>

      {mode === "shader" ? (
        <>
          <div className="tl-panes" data-even data-pane={large ? "detail" : pane} style={large ? { gridTemplateColumns: "minmax(0, 1fr)" } : undefined}>
            <div className="tl-pane" style={large ? { display: "none" } : undefined}>
              <div className="tl-actions border-b border-(--hz-line) p-2.5">
                {SHADER_PRESETS.map((p) => (
                  <button key={p.id} type="button" className="hz-btn" aria-pressed={presetId === p.id && code === p.wgslBody} onClick={() => { setPresetId(p.id); setCode(p.wgslBody); }}>{p.name}</button>
                ))}
              </div>
              <textarea
                className="tl-mono min-h-0 flex-1 resize-none bg-(--hz-app-well) p-3.5 text-[length:var(--hz-text-s)] leading-relaxed -outline-offset-2"
                aria-label="Code de l’effet, en WGSL" spellCheck={false} autoCapitalize="off" wrap="off" value={code} onChange={(e) => setCode(e.target.value)}
              />
              {shaderErr && <div className="max-h-40 overflow-auto p-2.5"><Note tone="bad"><span className="whitespace-pre-wrap">{shaderErr}</span></Note></div>}
            </div>
            <div className="tl-pane">
              <canvas
                ref={canvasRef} className="block min-h-0 w-full flex-1 touch-none bg-black" aria-label="Image calculée en direct"
                onPointerMove={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  mouseRef.current = { x: (e.clientX - r.left) / Math.max(1, r.width), y: (e.clientY - r.top) / Math.max(1, r.height) };
                }}
              />
              <label className="tl-row px-3.5 py-2"><span className="tl-muted">Vitesse</span><input type="range" min={0} max={3} step={0.1} value={speed} aria-valuetext={`${speed.toFixed(1)} fois`} onChange={(e) => setSpeed(Number(e.target.value))} /><span className="tl-num w-9 text-right">{speed.toFixed(1).replace(".", ",")}×</span></label>
              <p className="tl-small px-3.5 pb-2.5">Passez le doigt ou la souris sur l’image pour la déformer.</p>
            </div>
          </div>
          <PaneSwitch value={pane} onChange={setPane} options={[{ value: "detail", label: "Image" }, { value: "list", label: "Code" }]} />
        </>
      ) : (
        <div className="tl-scroll">
          <div className="tl-page">
            <canvas ref={scopeCanvasRef} className="h-32 w-full rounded-lg text-(--hz-accent)" aria-label="Forme du son" />
            <div className="tl-form-2 !gap-5">
              <div className="tl-label">Son<Segmented label="Son" value={waveform as (typeof WAVES)[number]["value"]} options={WAVES} onChange={setWaveform} /></div>
              <label className="tl-label" title="Filtre passe-bas"><span className="tl-between">Brillance<span className="tl-num">{cutoff} Hz</span></span><input type="range" min={200} max={8000} step={50} value={cutoff} onChange={(e) => setCutoff(Number(e.target.value))} /></label>
              <label className="tl-label"><span className="tl-between">Durée<span className="tl-num">{release.toFixed(2).replace(".", ",")} s</span></span><input type="range" min={0.08} max={1.8} step={0.04} value={release} onChange={(e) => setRelease(Number(e.target.value))} /></label>
            </div>
            <div className="tl-between">
              <p className="tl-muted">Jouez avec la souris, le doigt ou les lettres du clavier.</p>
              <button type="button" className="hz-btn hz-btn-primary" aria-pressed={arpPlaying} onClick={() => setArpPlaying((v) => !v)}>{arpPlaying ? <Square size={14} /> : <Play size={15} />}{arpPlaying ? "Arrêter la mélodie" : "Jouer une mélodie"}</button>
            </div>
            <div className="ss-keys" role="group" aria-label="Clavier">
              {SYNTH_KEYS.map((k) => (
                <button key={k.note} type="button" data-black={k.black || undefined} data-on={activeNote === k.note || undefined} aria-label={k.note} onPointerDown={() => triggerNote(k.freq, k.note)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); triggerNote(k.freq, k.note); } }}>
                  <span className="tl-wide">{k.key.toUpperCase()}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
