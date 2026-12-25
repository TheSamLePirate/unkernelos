/** Images, videos, sounds and PDFs of the machine or of this device; screen and camera recording; a timer. */
import { Effect } from "effect";
import { Camera, Download, FileAudio, FolderOpen, MonitorPlay, Pause, Play, RotateCcw, Save, Square, Upload, ZoomIn, ZoomOut } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { appRuntime, GuestFsService, VmService } from "../../core/runtime.ts";
import { uiSounds } from "../../core/ui-sounds.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { Button, formatBytes, Note, Segmented } from "./settings/kit.tsx";

type Tab = "viewer" | "recorder" | "timer";
type Kind = "image" | "video" | "audio" | "pdf" | "other";
interface Media {
  readonly name: string;
  readonly kind: Kind;
  readonly url: string;
  readonly size: number;
}

const TYPES: Readonly<Record<string, readonly [Kind, string]>> = {
  png: ["image", "image/png"],
  jpg: ["image", "image/jpeg"],
  jpeg: ["image", "image/jpeg"],
  gif: ["image", "image/gif"],
  webp: ["image", "image/webp"],
  avif: ["image", "image/avif"],
  svg: ["image", "image/svg+xml"],
  bmp: ["image", "image/bmp"],
  ico: ["image", "image/x-icon"],
  mp4: ["video", "video/mp4"],
  m4v: ["video", "video/mp4"],
  webm: ["video", "video/webm"],
  mov: ["video", "video/quicktime"],
  mkv: ["video", "video/x-matroska"],
  ogv: ["video", "video/ogg"],
  mp3: ["audio", "audio/mpeg"],
  wav: ["audio", "audio/wav"],
  ogg: ["audio", "audio/ogg"],
  opus: ["audio", "audio/ogg"],
  flac: ["audio", "audio/flac"],
  m4a: ["audio", "audio/mp4"],
  aac: ["audio", "audio/aac"],
  pdf: ["pdf", "application/pdf"],
};
const typeOf = (name: string): readonly [Kind, string] => TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? ["other", "application/octet-stream"];

const download = (url: string, name: string) => {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
};
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

const Viewer: React.FC<{ hidden: boolean; onAsked: () => void }> = ({ hidden, onAsked }) => {
  const wm = useWm();
  const [path, setPath] = useState("");
  const [media, setMedia] = useState<Media | null>(null);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => () => void (media && URL.revokeObjectURL(media.url)), [media]);

  const show = (name: string, blob: Blob) => {
    setMedia({ name, kind: typeOf(name)[0], url: URL.createObjectURL(blob), size: blob.size });
    setZoom(1);
    setError(null);
  };
  const openGuest = useCallback(async (file: string) => {
    const clean = file.trim();
    if (!clean) return;
    setLoading(true);
    const res = await appRuntime.runPromise(Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.readFileBytes(clean))));
    setLoading(false);
    const name = clean.split("/").pop() || clean;
    if (res._tag === "Left") setError(`${name} ne s’ouvre pas : ${res.left.message}`);
    else show(name, new Blob([new Uint8Array(res.right)], { type: typeOf(name)[1] }));
  }, []);

  // Asked by the file manager or an agent.
  useEffect(() => {
    const target = wm.mediaOpenFilePath;
    if (!target) return;
    wmStore.clearMediaOpenFile();
    onAsked();
    setPath(target);
    void openGuest(target);
  }, [wm.mediaOpenFilePath, openGuest, onAsked]);

  const pick = (file: File | undefined) => file && show(file.name, file);
  return (
    <div
      style={{ display: hidden ? "none" : "contents" }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        pick(e.dataTransfer.files?.[0]);
      }}
    >
      <form
        className="uk-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void openGuest(path);
        }}
      >
        <input className="uk-field uk-mono uk-grow" value={path} aria-label="Fichier de la machine" placeholder="/home/user/workspace/photo.png" spellCheck={false} autoCapitalize="off" onChange={(e) => setPath(e.target.value)} />
        <Button disabled={!path.trim()} busy={loading} onClick={() => void openGuest(path)}>
          Ouvrir
        </Button>
        <input ref={picker} type="file" accept="image/*,video/*,audio/*,.pdf" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </form>
      {error ? (
        <div style={{ padding: 12 }}>
          <Note tone="danger">{error}</Note>
        </div>
      ) : null}
      {media ? (
        <>
          <div className="ms-stage">
            {media.kind === "image" ? <img src={media.url} alt={media.name} style={zoom === 1 ? undefined : { maxWidth: "none", maxHeight: "none", width: `${zoom * 100}%`, margin: "auto" }} /> : null}
            {media.kind === "video" ? <video src={media.url} controls autoPlay /> : null}
            {media.kind === "audio" ? (
              <div style={{ display: "grid", gap: 16, justifyItems: "center", width: "min(420px, 90%)" }}>
                <FileAudio size={40} aria-hidden />
                <audio src={media.url} controls autoPlay style={{ width: "100%" }} />
              </div>
            ) : null}
            {media.kind === "pdf" ? <iframe src={media.url} title={media.name} /> : null}
            {media.kind === "other" ? <p className="uk-empty">Ce format ne s’affiche pas ici. Téléchargez-le, ou ouvrez-le dans l’éditeur.</p> : null}
          </div>
          <div className="uk-toolbar" style={{ borderTop: "1px solid var(--hz-line, #ffffff1f)", borderBottom: 0 }}>
            <span className="uk-grow uk-truncate">
              {media.name} <span className="uk-dim uk-small uk-num">{formatBytes(media.size)}</span>
            </span>
            {media.kind === "image" ? (
              <>
                <Button kind="quiet" icon={ZoomOut} aria-label="Réduire" title="Réduire" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} />
                <Button kind="quiet" icon={ZoomIn} aria-label="Agrandir" title="Agrandir" disabled={zoom >= 6} onClick={() => setZoom((z) => z + 0.5)} />
              </>
            ) : null}
            <Button kind="quiet" icon={Download} aria-label="Télécharger" title="Télécharger" onClick={() => download(media.url, media.name)} />
            <Button onClick={() => setMedia(null)}>Fermer</Button>
          </div>
        </>
      ) : (
        <div className="uk-stage uk-empty" style={{ gap: 14 }}>
          <p style={{ maxWidth: "42ch" }}>Déposez une image, une vidéo, un son ou un PDF ici.</p>
          <div className="uk-actions" style={{ justifyContent: "center" }}>
            <Button kind="primary" icon={Upload} onClick={() => picker.current?.click()}>
              Choisir sur cet appareil
            </Button>
            <Button icon={FolderOpen} onClick={() => wmStore.openDirInExplorer(wm.activeWorkspaceDir)}>
              Fichiers de la machine
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

const REFUSED: Readonly<Record<string, string>> = {
  NotAllowedError: "Le navigateur n’a pas eu votre accord.",
  NotFoundError: "Aucune caméra ni micro sur cet appareil.",
  NotReadableError: "La caméra ou le micro est déjà pris par une autre application.",
};

const Recorder: React.FC<{ hidden: boolean }> = ({ hidden }) => {
  const wm = useWm();
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<{ readonly blob: Blob; readonly url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const canShareScreen = Boolean(navigator.mediaDevices?.getDisplayMedia);

  useEffect(() => {
    if (!stream) return;
    setSeconds(0);
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => {
      clearInterval(id);
      for (const t of stream.getTracks()) t.stop();
    };
  }, [stream]);
  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result]);

  const start = async (what: "screen" | "camera") => {
    setError(null);
    try {
      const next =
        what === "screen"
          ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
          : await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      const mimeType = ["video/webm;codecs=vp9,opus", "video/webm", "video/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(next, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => void (e.data.size > 0 && chunks.push(e.data));
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: rec.mimeType.split(";")[0] });
        setResult({ blob, url: URL.createObjectURL(blob) });
        setStream(null);
      };
      // « Arrêter le partage » in the browser's own bar.
      next.getVideoTracks()[0]?.addEventListener("ended", () => rec.state !== "inactive" && rec.stop());
      recorder.current = rec;
      setResult(null);
      rec.start(500);
      setStream(next);
    } catch (e) {
      setError(REFUSED[(e as DOMException).name] ?? String(e));
    }
  };

  const extension = result?.blob.type === "video/mp4" ? "mp4" : "webm";
  const save = async () => {
    if (!result) return;
    setSaving(true);
    const dir = `${wm.activeWorkspaceDir || "/home/user/workspace"}/enregistrements`;
    const file = `${dir}/capture-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${extension}`;
    const bytes = new Uint8Array(await result.blob.arrayBuffer());
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.gen(function* () {
          const fs = yield* GuestFsService;
          yield* fs.mkdir(dir);
          yield* fs.writeFileBytes(file, bytes);
          yield* (yield* VmService).syncDisk();
        }),
      ),
    );
    setSaving(false);
    if (res._tag === "Right") wmStore.pushToast("Enregistré dans la machine", file, "success");
    else wmStore.pushToast("Enregistrement impossible", res.left.message, "error");
  };

  return (
    <div style={{ display: hidden ? "none" : "contents" }}>
      <div className="uk-toolbar">
        {stream ? (
          <>
            <span className="uk-grow uk-num" role="timer">
              <span className="uk-danger">Enregistrement</span> {clock(seconds)}
            </span>
            <Button kind="danger" icon={Square} onClick={() => recorder.current?.stop()}>
              Arrêter
            </Button>
          </>
        ) : (
          <>
            <Button icon={MonitorPlay} disabled={!canShareScreen} title={canShareScreen ? undefined : "Ce navigateur ne sait pas filmer l’écran"} onClick={() => void start("screen")}>
              Filmer l’écran
            </Button>
            <Button icon={Camera} onClick={() => void start("camera")}>
              Filmer avec la caméra
            </Button>
          </>
        )}
      </div>
      {error ? (
        <div style={{ padding: 12 }}>
          <Note tone="warn">{error}</Note>
        </div>
      ) : null}
      {stream ? (
        <div className="ms-stage">
          <video ref={(el) => void (el && el.srcObject !== stream && (el.srcObject = stream))} muted autoPlay playsInline />
        </div>
      ) : result ? (
        <>
          <div className="ms-stage">
            <video src={result.url} controls playsInline />
          </div>
          <div className="uk-toolbar" style={{ borderTop: "1px solid var(--hz-line, #ffffff1f)", borderBottom: 0 }}>
            <span className="uk-grow uk-num uk-muted">{formatBytes(result.blob.size)}</span>
            <Button icon={Download} onClick={() => download(result.url, `capture.${extension}`)}>
              Télécharger
            </Button>
            <Button kind="primary" icon={Save} busy={saving} onClick={() => void save()}>
              Garder dans la machine
            </Button>
          </div>
        </>
      ) : (
        <p className="uk-stage uk-empty">Filmez votre écran, un onglet ou la caméra. Rien ne quitte cet appareil.</p>
      )}
    </div>
  );
};

const DURATIONS = [
  { value: "25", label: "25 min" },
  { value: "50", label: "50 min" },
  { value: "5", label: "Pause 5 min" },
  { value: "15", label: "Pause 15 min" },
] as const;

const Timer: React.FC<{ hidden: boolean }> = ({ hidden }) => {
  const [minutes, setMinutes] = useState<(typeof DURATIONS)[number]["value"]>("25");
  const [left, setLeft] = useState(25 * 60);
  /** When it ends: a background tab's timers are late, the clock is not. */
  const [end, setEnd] = useState<number | null>(null);

  useEffect(() => {
    if (end === null) return;
    const id = setInterval(() => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(s);
      if (s > 0) return;
      setEnd(null);
      uiSounds.playNotify();
      wmStore.pushToast("C’est terminé", "Le minuteur est arrivé au bout.", "success");
    }, 500);
    return () => clearInterval(id);
  }, [end]);

  const reset = (m = minutes) => {
    setEnd(null);
    setLeft(Number(m) * 60);
  };
  return (
    <div className="uk-stage" style={{ display: hidden ? "none" : undefined, gap: 28, padding: 16 }}>
      <Segmented
        label="Durée"
        value={minutes}
        options={DURATIONS}
        onChange={(m) => {
          setMinutes(m);
          reset(m);
        }}
      />
      <div className="ms-clock" role="timer">
        {clock(left)}
      </div>
      <div className="uk-actions">
        <Button kind="primary" icon={end === null ? Play : Pause} disabled={left === 0} onClick={() => setEnd(end === null ? Date.now() + left * 1000 : null)}>
          {end === null ? "Démarrer" : "Pause"}
        </Button>
        <Button icon={RotateCcw} onClick={() => reset()}>
          Remettre à zéro
        </Button>
      </div>
    </div>
  );
};

/** The three stay mounted: a recording or a timer goes on under another tab. */
export const MediaStudioApp: React.FC = () => {
  const [tab, setTab] = useState<Tab>("viewer");
  const showViewer = useCallback(() => setTab("viewer"), []);
  return (
    <div className="uk">
      <div className="uk-toolbar">
        <Segmented
          label="Outil"
          value={tab}
          onChange={setTab}
          options={[
            { value: "viewer", label: "Visionneuse" },
            { value: "recorder", label: "Enregistreur" },
            { value: "timer", label: "Minuteur" },
          ]}
        />
      </div>
      <Viewer hidden={tab !== "viewer"} onAsked={showViewer} />
      <Recorder hidden={tab !== "recorder"} />
      <Timer hidden={tab !== "timer"} />
    </div>
  );
};
