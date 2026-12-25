import { Effect } from "effect";
import { ChevronDown, FolderOpen, Music2, Pause, Play, Plus, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Trash2, Volume2, VolumeX } from "lucide-react";
import React, {
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  WindowSessionContext,
  useAppSurface,
  useSurfaceRevision,
} from "../../core/app-surface-registry.tsx";
import { Mp3Player } from "../../core/mp3-player.ts";
import { formatBytes } from "./settings/kit.tsx";
import { appRuntime, GuestFsService } from "../../core/runtime.ts";
import { askConfirm, askText } from "../horizon/ask.ts";
import { Empty, errorText, IconButton, Note } from "./shared/tool.tsx";
import "./music-player.css";
const time = (value: number) =>
  Number.isFinite(value)
    ? Math.floor(value / 60) +
      ":" +
      String(Math.floor(value % 60)).padStart(2, "0")
    : "0:00";
let mediaOwner: Mp3Player | null = null;
export function MusicPlayerApp() {
  const win = useContext(WindowSessionContext),
    [player] = useState(() => new Mp3Player()),
    state = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const audio = useRef<HTMLAudioElement>(null),
    picker = useRef<HTMLInputElement>(null),
    openedPath = useRef("");
  const [query, setQuery] = useState(""),
    [pane, setPane] = useState<"list" | "detail">("list"),
    [busy, setBusy] = useState(false),
    [localError, setLocalError] = useState("");
  const current = state.tracks.find((t) => t.id === state.currentId),
    tracks = state.tracks.filter((t) =>
      [t.title, t.artist, t.album]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
    );
  const perform = (fn: () => unknown | Promise<unknown>) => {
    setLocalError("");
    void Promise.resolve()
      .then(fn)
      .catch((e) => setLocalError(errorText(e)));
  };
  const importSource = async (args: Record<string, unknown>) => {
    if (typeof args.path === "string" && args.path.startsWith("/")) {
      const bytes = await appRuntime.runPromise(
        Effect.flatMap(GuestFsService, (fs) =>
          fs.readFileBytes(args.path as string),
        ),
      );
      return player.add(
        new Blob([new Uint8Array(bytes)], { type: "audio/mpeg" }),
        args.path.split("/").at(-1) ?? "Audio.mp3",
        args.path,
      );
    }
    if (typeof args.url === "string") return player.addUrl(args.url);
    throw new Error("Indiquez path (fichier Linux) ou url (HTTP/S).");
  };
  useEffect(() => {
    const detach = player.attach(audio.current!);
    void player.initialize();
    return detach;
  }, [player]);
  useEffect(() => {
    const path = String(win?.props?.filePath ?? "");
    if (path && path !== openedPath.current) {
      openedPath.current = path;
      perform(() => importSource({ path }));
    }
  }, [win?.props?.filePath]);
  const revision = useSurfaceRevision(
    state.currentId,
    state.playing,
    state.volume,
    state.muted,
    state.shuffle,
    state.repeat,
    state.tracks.map((t) => t.id).join(","),
    state.error,
  );
  const number = (key: string, label: string) => ({
    type: "object",
    properties: { [key]: { type: "number", description: label } },
    required: [key],
  });
  const flag = (key: string) => ({
    type: "object",
    properties: { [key]: { type: "boolean" } },
    required: [key],
  });
  const byId = {
    type: "object",
    properties: { id: { type: "string" } },
    required: ["id"],
  };
  useAppSurface({
    document: "sonora:library",
    title: current ? current.title + " · Musique" : "Musique",
    revision,
    status: state.error
      ? "disconnected"
      : state.loading
        ? "loading"
        : state.playing
          ? "live"
          : "paused",
    dock: {
      label: state.playing ? "Mettre la musique en pause" : "Lire la musique",
      glyph: state.playing ? "pause" : "play",
      primaryAction: "toggle",
      value: current?.title ?? "Musique",
      detail: current
        ? current.artist + " · " + current.title
        : "Ajoutez vos MP3",
      progress: state.duration ? state.position / state.duration : 0,
    },
    state: {
      ...state,
      current: current ? { ...current, url: undefined } : null,
      tracks: state.tracks.map(({ url, ...t }) => ({ ...t, remote: !!url })),
      formats: "MP3 et formats audio décodables par le navigateur",
    },
    actions: {
      play: { label: "Lire la musique", run: () => player.play() },
      pause: { label: "Mettre en pause", run: () => player.pause() },
      toggle: { label: "Basculer lecture/pause", run: () => player.toggle() },
      next: { label: "Piste suivante", run: () => player.advance() },
      previous: {
        label: "Piste précédente ou début",
        run: () => player.advance(false, true),
      },
      seek: {
        label: "Déplacer la tête de lecture (secondes)",
        paramsSchema: number("seconds", "Position en secondes"),
        run: (a) => player.seek(a.seconds),
      },
      volume: {
        label: "Régler le volume (0–1)",
        paramsSchema: number("value", "Volume entre 0 et 1"),
        run: (a) => player.volume(a.value),
      },
      mute: {
        label: "Couper ou rétablir le son",
        paramsSchema: flag("muted"),
        run: (a) => player.mute(a.muted),
      },
      shuffle: {
        label: "Lecture aléatoire",
        paramsSchema: flag("enabled"),
        run: (a) => player.shuffle(a.enabled),
      },
      repeat: {
        label: "Répétition",
        paramsSchema: {
          type: "object",
          properties: { mode: { enum: ["off", "all", "one"] } },
          required: ["mode"],
        },
        run: (a) => player.repeat(a.mode),
      },
      select: {
        label: "Sélectionner une piste",
        paramsSchema: {
          ...byId,
          properties: { id: { type: "string" }, play: { type: "boolean" } },
        },
        run: (a) => player.select(String(a.id), a.play === true),
      },
      remove: {
        label: "Retirer une piste de la bibliothèque",
        paramsSchema: byId,
        run: (a) => player.remove(String(a.id)),
      },
      clear: { label: "Vider la bibliothèque", run: () => player.clear() },
      import: {
        label: "Importer un audio Linux ou une URL",
        paramsSchema: {
          type: "object",
          properties: { path: { type: "string" }, url: { type: "string" } },
        },
        run: importSource,
      },
    },
  });
  useEffect(() => {
    if (!("mediaSession" in navigator) || !state.playing) return;
    mediaOwner = player;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current?.title ?? "Musique",
      artist: current?.artist ?? "",
      album: current?.album ?? "",
    });
    const handlers: Partial<
      Record<MediaSessionAction, MediaSessionActionHandler>
    > = {
      play: () => perform(() => player.play()),
      pause: () => player.pause(),
      nexttrack: () => perform(() => player.advance()),
      previoustrack: () => perform(() => player.advance(false, true)),
      seekto: (d) => {
        if (d.seekTime !== undefined) player.seek(d.seekTime);
      },
    };
    for (const [action, handler] of Object.entries(handlers))
      try {
        navigator.mediaSession.setActionHandler(
          action as MediaSessionAction,
          handler!,
        );
      } catch {}
    return () => {
      if (mediaOwner !== player) return;
      mediaOwner = null;
      for (const action of Object.keys(handlers))
        try {
          navigator.mediaSession.setActionHandler(
            action as MediaSessionAction,
            null,
          );
        } catch {}
    };
  }, [player, state.playing, current?.id]);
  const addFiles = async (files: FileList | File[]) => {
    setBusy(true);
    setLocalError("");
    try {
      for (const file of Array.from(files)) await player.add(file, file.name);
    } catch (e) {
      setLocalError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const importFrom = async () => {
    const value = await askText({ title: "Ajouter depuis Linux ou le web", text: "Le chemin d’un fichier audio de la machine, comme /home/user/Musique/titre.mp3, ou une adresse https.", action: "Ajouter" });
    if (value?.trim()) perform(() => importSource(value.trim().startsWith("/") ? { path: value.trim() } : { url: value.trim() }));
  };
  const remove = async (id: string, title: string) => {
    if (await askConfirm({ title: `Retirer « ${title} » ?`, text: "Le titre quitte cette bibliothèque. Le fichier d’origine n’est pas touché.", action: "Retirer", danger: true })) perform(() => player.remove(id));
  };
  const add = (
    <button type="button" className={current ? "hz-btn" : "hz-btn hz-btn-primary"} disabled={busy} aria-label="Ajouter des titres" onClick={() => picker.current?.click()}>
      <Plus size={15} />{busy ? "Ajout…" : <>Ajouter{!current && " des titres"}</>}
    </button>
  );
  const problem = localError || state.error || state.storageError;
  const repeatName = { off: "Répéter : non", all: "Répéter : toute la liste", one: "Répéter : ce titre" }[state.repeat];
  const playButton = (
    <button type="button" className="mu-play" aria-label={state.playing ? "Mettre en pause" : "Lire la musique"} disabled={!current || state.loading} onClick={() => perform(() => player.toggle())}>
      {state.playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
    </button>
  );
  const next = <IconButton label="Titre suivant" icon={SkipForward} disabled={!current} onClick={() => perform(() => player.advance())} />;

  return (
    <div
      className="tl hz-app"
      data-music-player
      data-playing={state.playing}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
        else {
          const raw = e.dataTransfer.getData("application/x-unkernel-file");
          if (raw) perform(() => importSource({ path: JSON.parse(raw).path }));
        }
      }}
    >
      <audio ref={audio} data-sonora-audio hidden />
      <input
        ref={picker} type="file" accept="audio/*,.mp3" multiple hidden
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="tl-panes mu-panes" data-pane={pane}>
        <section className="tl-pane" aria-label="Votre collection">
          <div className="tl-bar">
            <input className="tl-field tl-grow" type="search" aria-label="Chercher un titre" placeholder="Un titre, un artiste" value={query} onChange={(e) => setQuery(e.target.value)} />
            <IconButton label="Ajouter depuis Linux ou le web" icon={FolderOpen} onClick={() => void importFrom()} />
            {state.tracks.length > 0 && add}
          </div>
          {problem && <div className="p-2.5"><Note tone="bad">{problem}</Note></div>}
          <div className="tl-scroll">
            <ul className="tl-list">
              {tracks.map((track) => (
                <li key={track.id}>
                  <button type="button" className="tl-item" aria-current={track.id === state.currentId} title={`Lire ${track.title}`} onClick={() => perform(() => player.select(track.id, true))}>
                    <strong>{track.title}</strong>
                    <small className="tl-num">{track.duration ? time(track.duration) : track.bytes ? formatBytes(track.bytes) : "En ligne"}</small>
                    <span>{track.artist}</span>
                  </button>
                  <IconButton label={`Retirer ${track.title}`} icon={Trash2} onClick={() => void remove(track.id, track.title)} />
                </li>
              ))}
            </ul>
            {!tracks.length && (
              state.tracks.length
                ? <Empty title="Aucun titre trouvé">Essayez un autre mot.</Empty>
                : <Empty icon={Music2} title="Votre musique, ici" actions={add}>Déposez des fichiers audio dans cette fenêtre, ou choisissez-les sur votre appareil. Ils restent dans ce navigateur.</Empty>
            )}
          </div>
        </section>

        <section className="tl-pane" aria-label="À l’écoute">
          <IconButton className="tl-back m-2 self-start" label="Votre collection" icon={ChevronDown} onClick={() => setPane("list")} />
          <div className="mu-now">
            <div className="mu-disc" aria-hidden><Music2 size={26} strokeWidth={1.6} /></div>
            <h2 className="tl-cut">{current?.title ?? "Rien à l’écoute"}</h2>
            <p className="tl-muted tl-cut">{current ? [current.artist, current.album].filter(Boolean).join(", ") : "Choisissez un titre dans la liste."}</p>
          </div>
          <div className="mu-transport">
            <div className="tl-row tl-small tl-num">
              <time>{time(state.position)}</time>
              <input
                type="range" min="0" max={state.duration || 1} step="0.1" aria-label="Position de lecture" aria-valuetext={time(state.position)}
                value={Math.min(state.position, state.duration || 1)} disabled={!state.duration}
                onChange={(e) => perform(() => player.seek(e.target.value))}
              />
              <time>{time(state.duration)}</time>
            </div>
            <div className="mu-keys">
              <IconButton label="Lecture aléatoire" icon={Shuffle} on={state.shuffle} onClick={() => player.shuffle(!state.shuffle)} />
              <IconButton label="Titre précédent" icon={SkipBack} disabled={!current} onClick={() => perform(() => player.advance(false, true))} />
              {playButton}
              {next}
              <IconButton label={repeatName} icon={state.repeat === "one" ? Repeat1 : Repeat} on={state.repeat !== "off"} onClick={() => player.repeat(state.repeat === "off" ? "all" : state.repeat === "all" ? "one" : "off")} />
            </div>
            <div className="mu-volume">
              <IconButton label={state.muted ? "Rétablir le son" : "Couper le son"} icon={state.muted ? VolumeX : Volume2} on={state.muted} onClick={() => player.mute(!state.muted)} />
              <input aria-label="Volume" type="range" min="0" max="1" step=".01" value={state.volume} onChange={(e) => player.volume(e.target.value)} />
            </div>
          </div>
        </section>
      </div>

      {pane === "list" && current && (
        <div className="mu-mini">
          <button type="button" className="tl-item" onClick={() => setPane("detail")} aria-label={`Ouvrir la lecture : ${current.title}`}><strong>{current.title}</strong><span>{current.artist}</span></button>
          {playButton}
          {next}
        </div>
      )}
    </div>
  );
}
