import {
  useAppSurface,
  useSurfaceRevision,
  WindowSessionContext,
} from "../../core/app-surface-registry.tsx";
import { Effect } from "effect";
import {
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Bot,
  Clipboard,
  Code2,
  Copy,
  Download,
  Ellipsis,
  Eye,
  File,
  FileCode2,
  FileImage,
  FilePlus2,
  Film,
  Folder,
  FolderGit2,
  FolderPlus,
  HardDrive,
  Home,
  Laptop,
  LayoutGrid,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Search,
  Star,
  Terminal,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { FileSystemError } from "../../core/errors.ts";
import type { FsEntry, GuestFsApi } from "../../core/fs-service.ts";
import { hostMountManager, useHostMounts } from "../../core/host-mount.ts";
import { appRuntime, GuestFsService, VmService } from "../../core/runtime.ts";
import { useIsMobile } from "../../core/use-viewport.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm, askReplace, askText } from "../horizon/ask.ts";
import { Tool } from "../horizon/Tool.tsx";

const PLACES = [
  { label: "Tous les projets", path: "/home/user/workspace", icon: FolderGit2 },
  { label: "Dossier personnel", path: "/home/user", icon: Home },
  { label: "Stockage durable", path: "/data", icon: HardDrive },
  { label: "Système Linux", path: "/", icon: HardDrive },
  { label: "Fichiers temporaires", path: "/tmp", icon: Folder },
];

type SortKey = "name" | "size" | "type";
type ViewMode = "list" | "grid";

interface ClipboardItem {
  readonly mode: "copy" | "cut";
  readonly entry: FsEntry;
}

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|ico|bmp)$/i;
const MEDIA_STUDIO_RE =
  /\.(pdf|mp4|webm|mov|mkv|ogv|mp3|wav|ogg|flac|m4a|aac)$/i;
const CODE_RE =
  /\.(ts|tsx|js|jsx|mjs|py|rs|go|sh|json|html|css|md|yml|yaml|toml|sql|c|cpp|h|wgsl|glsl)$/i;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  const [n, unit] = bytes < 1024 * 1024 ? [bytes / 1024, "Ko"] : [bytes / 1024 / 1024, "Mo"];
  return `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${unit}`;
}

function guessMime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "application/octet-stream";
}

function fileIcon(e: FsEntry): readonly [LucideIcon, string] {
  if (e.isDir) return [Folder, "text-(--hz-accent)"];
  if (MEDIA_STUDIO_RE.test(e.name)) return [Film, "text-(--hz-code-red)"];
  if (IMAGE_RE.test(e.name)) return [FileImage, "text-(--hz-code-green)"];
  if (CODE_RE.test(e.name)) return [FileCode2, "text-(--hz-code-blue)"];
  return [File, "text-zinc-400"];
}

const Places: React.FC<{
  title: string;
  items: readonly { path: string; label: string; icon: LucideIcon }[];
  cwd: string;
  go: (path: string) => void;
}> = ({ title, items, cwd, go }) =>
  items.length > 0 && (
    <section>
      <h3 className="px-2.5 pb-1 text-xs text-zinc-400">{title}</h3>
      {items.map((p) => (
        <button
          key={p.path}
          type="button"
          title={p.path}
          aria-current={cwd === p.path || undefined}
          onClick={() => go(p.path)}
          className="flex min-h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-zinc-300 hover:bg-white/8 aria-[current]:bg-white/12 aria-[current]:text-white pointer-coarse:min-h-11 pointer-coarse:text-[15px]"
        >
          <p.icon className="h-4 w-4 shrink-0" />
          <span className="truncate">{p.label}</span>
        </button>
      ))}
    </section>
  );

export const FileExplorerApp: React.FC = () => {
  const wm = useWm();
  const session = React.useContext(WindowSessionContext);
  const hostMounts = useHostMounts();
  const isMobile = useIsMobile();

  const [cwd, setCwd] = useState(
    typeof session?.props?.directory === "string"
      ? session.props.directory
      : wm.activeWorkspaceDir || "/home/user/workspace",
  );
  const [history, setHistory] = useState<string[]>([
    wm.activeWorkspaceDir || "/home/user/workspace",
  ]);
  const [histIdx, setHistIdx] = useState(0);
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(cwd);

  const [entries, setEntries] = useState<readonly FsEntry[]>([]);
  const [projects, setProjects] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = () => {
    setSearch("");
    setSearchOpen(false);
  };
  const [showHidden, setShowHidden] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sidebarOpen, setSidebarOpen] = useState(!isMobile);

  const [selectedFile, setSelectedFile] = useState<FsEntry | null>(null);
  const [editorText, setEditorText] = useState("");
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [clipboard, setClipboard] = useState<ClipboardItem | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    entry: FsEntry;
  } | null>(null);

  const [menu, setMenu] = useState<{
    kind: "add" | "more";
    x: number;
    y: number;
  } | null>(null);

  const uploadInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const dir = session?.props?.directory;
    if (typeof dir === "string" && dir !== cwd) void loadDir(dir, true);
  }, [session?.props?.directory]);
  useEffect(() => {
    if (session && session.props?.directory !== cwd)
      wmStore.updateWindowProps(session.id, { directory: cwd });
  }, [cwd]);
  const revision = useSurfaceRevision(
    cwd,
    selectedFile?.path,
    editorText,
    loading,
    entries,
  );
  useAppSurface({
    document: selectedFile?.path ?? cwd,
    title: selectedFile?.name ?? cwd.split("/").at(-1),
    revision,
    status: error ? "disconnected" : loading ? "loading" : "live",
    state: {
      directory: cwd,
      selected: selectedFile?.path,
      entries: entries.map((e) => ({
        name: e.name,
        path: e.path,
        isDir: e.isDir,
      })),
      dirty,
    },
    actions: {
      refresh: {
        label: "Actualiser ce dossier",
        run: async () => {
          await loadDir(cwd, false);
          return { directory: cwd };
        },
      },
    },
  });

  const loadProjects = useCallback(async () => {
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) =>
          fs.listProjects("/home/user/workspace"),
        ),
      ),
    );
    if (res._tag === "Right") setProjects(res.right);
  }, []);

  const loadDir = useCallback(
    async (dir: string, pushHist = true) => {
      setLoading(true);
      setError(null);
      const clean = dir.trim().replace(/\/+/g, "/") || "/";
      const res = await appRuntime.runPromise(
        Effect.either(
          Effect.flatMap(GuestFsService, (fs) => fs.listDir(clean)),
        ),
      );
      setLoading(false);
      if (res._tag === "Left") {
        if (clean.startsWith("/home/user/workspace")) {
          await appRuntime.runPromise(
            Effect.either(
              Effect.flatMap(GuestFsService, (fs) => fs.mkdir(clean)),
            ),
          );
          const retry = await appRuntime.runPromise(
            Effect.either(
              Effect.flatMap(GuestFsService, (fs) => fs.listDir(clean)),
            ),
          );
          if (retry._tag === "Right") {
            setCwd(clean);
            setPathDraft(clean);
            setEntries(retry.right);
            return;
          }
        }
        setError(res.left.message);
      } else {
        setCwd(clean);
        setPathDraft(clean);
        setEntries(res.right);
        if (pushHist) {
          setHistory((prev) => {
            const next = [...prev.slice(0, histIdx + 1), clean];
            setHistIdx(next.length - 1);
            return next;
          });
        }
      }
    },
    [histIdx],
  );

  useEffect(() => {
    void loadDir(cwd, false);
    void loadProjects();
  }, []);

  // Honor external "Open Dir in Explorer" requests (TopBar / Studio / IDE / Command Palette)
  useEffect(() => {
    if (wm.explorerTargetDir) {
      const target = wm.explorerTargetDir;
      wmStore.clearExplorerTargetDir();
      setSelectedFile(null);
      void loadDir(target, true);
    }
  }, [wm.explorerTargetDir]);

  // Cleanup image preview object URLs
  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  const goBack = () => {
    if (histIdx <= 0) return;
    const nextIdx = histIdx - 1;
    setHistIdx(nextIdx);
    void loadDir(history[nextIdx]!, false);
  };

  const goForward = () => {
    if (histIdx >= history.length - 1) return;
    const nextIdx = histIdx + 1;
    setHistIdx(nextIdx);
    void loadDir(history[nextIdx]!, false);
  };

  const goUp = () => {
    if (cwd === "/") return;
    const parent = cwd.split("/").slice(0, -1).join("/") || "/";
    void loadDir(parent, true);
  };

  const openEntry = async (entry: FsEntry) => {
    setCtxMenu(null);
    if (entry.isDir) {
      setSelectedFile(null);
      await loadDir(entry.path, true);
      if (isMobile) setSidebarOpen(false);
      return;
    }
    // Route PDF, Video & Audio directly into Media & Capture Studio!
    if (MEDIA_STUDIO_RE.test(entry.name)) {
      wmStore.openFileInMedia(entry.path);
      return;
    }
    // Route Jupyter notebooks into the Polyglot Science Notebook
    if (/\.ipynb$/i.test(entry.name)) {
      wmStore.openFileInNotebook(entry.path);
      return;
    }
    setSelectedFile(entry);
    setDirty(false);
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
      setImagePreviewUrl(null);
    }

    if (IMAGE_RE.test(entry.name)) {
      const res = await appRuntime.runPromise(
        Effect.either(
          Effect.flatMap(GuestFsService, (fs) => fs.readFileBytes(entry.path)),
        ),
      );
      if (res._tag === "Right") {
        const bytes = new Uint8Array(res.right);
        const blob = new Blob([bytes.buffer], { type: guessMime(entry.name) });
        setImagePreviewUrl(URL.createObjectURL(blob));
        setEditorText("");
      } else {
        setEditorText(`Image illisible : ${res.left.message}`);
      }
      return;
    }

    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.readFileText(entry.path)),
      ),
    );
    if (res._tag === "Right") {
      setEditorText(res.right);
    } else {
      setEditorText(`Fichier illisible : ${res.left.message}`);
    }
  };

  const handleSave = async () => {
    if (!selectedFile) return;
    setSaving(true);
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.gen(function* () {
          const fs = yield* GuestFsService;
          const vm = yield* VmService;
          yield* fs.writeFileText(selectedFile.path, editorText);
          yield* vm.syncDisk();
        }),
      ),
    );
    setSaving(false);
    if (res._tag === "Right") {
      setDirty(false);
      wmStore.pushToast("Enregistré", selectedFile.name, "success");
      await loadDir(cwd, false);
    } else {
      wmStore.pushToast("Enregistrement impossible", res.left.message, "error");
    }
  };

  const handleCreate = async (kind: "file" | "dir") => {
    const name = await askText({
      title: kind === "dir" ? "Nouveau dossier" : "Nouveau fichier",
      action: "Créer",
    });
    if (!name) return;
    const target = `${cwd.replace(/\/$/, "")}/${name.trim()}`;
    const eff =
      kind === "dir"
        ? Effect.flatMap(GuestFsService, (fs) => fs.mkdir(target))
        : Effect.flatMap(GuestFsService, (fs) => fs.createFile(target));
    const res = await appRuntime.runPromise(Effect.either(eff));
    if (res._tag === "Right") {
      await loadDir(cwd, false);
      if (kind === "dir") void loadProjects();
    } else {
      wmStore.pushToast("Création impossible", res.left.message, "error");
    }
  };

  const handleRename = async (entry: FsEntry) => {
    const nextName = await askText({
      title: `Renommer ${entry.name}`,
      value: entry.name,
      action: "Renommer",
    });
    if (!nextName || !nextName.trim() || nextName.trim() === entry.name) return;
    const parent = entry.path.split("/").slice(0, -1).join("/") || "/";
    const toPath = `${parent}/${nextName.trim()}`.replace(/\/+/g, "/");
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.rename(entry.path, toPath)),
      ),
    );
    if (res._tag === "Right") {
      if (selectedFile?.path === entry.path) setSelectedFile(null);
      wmStore.pushToast(
        "Renommé",
        `${entry.name} → ${nextName.trim()}`,
        "success",
      );
      await loadDir(cwd, false);
      void loadProjects();
    } else {
      wmStore.pushToast("Nom impossible", res.left.message, "error");
    }
  };

  const handlePaste = async () => {
    if (!clipboard) return;
    const base = cwd.replace(/\/$/, "");
    let target = `${base}/${clipboard.entry.name}`;
    if (target === clipboard.entry.path) {
      target = `${base}/${clipboard.entry.name}.copy`;
    }
    const paste = (replace: boolean) =>
      appRuntime.runPromise(
        Effect.either(
          Effect.flatMap(GuestFsService, (fs) =>
            clipboard.mode === "cut"
              ? fs.rename(clipboard.entry.path, target, replace)
              : fs.copy(clipboard.entry.path, target, replace),
          ),
        ),
      );
    let res = await paste(false);
    if (res._tag === "Left" && res.left.taken && !clipboard.entry.isDir) {
      if (!(await askReplace([clipboard.entry.name]))) return;
      res = await paste(true);
    }
    if (res._tag === "Right") {
      wmStore.pushToast(
        clipboard.mode === "cut" ? "Déplacé" : "Copié",
        `${clipboard.entry.name} → ${cwd}`,
        "success",
      );
      if (clipboard.mode === "cut") setClipboard(null);
      await loadDir(cwd, false);
    } else {
      wmStore.pushToast("Collage impossible", res.left.message, "error");
    }
  };

  const handleDelete = async (entry: FsEntry) => {
    const sure = await askConfirm({
      title: `Supprimer ${entry.name} ?`,
      text: entry.isDir
        ? "Le dossier et tout son contenu seront effacés. Il n’y a pas de corbeille."
        : "Il n’y a pas de corbeille.",
      action: "Supprimer",
      danger: true,
    });
    if (!sure) return;
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.remove(entry.path)),
      ),
    );
    if (res._tag === "Right") {
      if (selectedFile?.path === entry.path) setSelectedFile(null);
      await loadDir(cwd, false);
      void loadProjects();
    } else {
      wmStore.pushToast("Suppression impossible", res.left.message, "error");
    }
  };

  const handleDownload = async (entry: FsEntry) => {
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.readFileBytes(entry.path)),
      ),
    );
    if (res._tag === "Right") {
      const bytes = new Uint8Array(res.right);
      const blob = new Blob([bytes.buffer]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = entry.name;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    // The list empties when the input is reset, and the question below waits.
    const all = Array.from(files);
    const dir = cwd.replace(/\/$/, "");
    const guest = <A,>(run: (fs: GuestFsApi) => Effect.Effect<A, FileSystemError>) =>
      appRuntime.runPromise(Effect.either(Effect.flatMap(GuestFsService, run)));
    const taken: string[] = [];
    for (const f of all) {
      const there = await guest((fs) => fs.exists(`${dir}/${f.name}`));
      if (there._tag === "Left" || there.right) taken.push(f.name);
    }
    if (taken.length > 0 && !(await askReplace(taken))) return;
    const failed: string[] = [];
    for (const f of all) {
      // A dropped folder looks like a file until it is read.
      const bytes = await f.arrayBuffer().then((b) => new Uint8Array(b), () => null);
      const res = bytes && (await guest((fs) => fs.writeFileBytes(`${dir}/${f.name}`, bytes)));
      if (res?._tag !== "Right") failed.push(f.name);
    }
    const added = all.length - failed.length;
    if (added > 0) wmStore.pushToast("Fichiers ajoutés", `${added} dans ${cwd}`, "success");
    if (failed.length > 0) wmStore.pushToast("Fichiers non ajoutés", failed.slice(0, 5).join(", "), "error");
    await loadDir(cwd, false);
  };

  const goPlace = (path: string) => {
    setSelectedFile(null);
    void loadDir(path, true);
    if (isMobile) setSidebarOpen(false);
  };

  const closeFile = async () => {
    if (
      dirty &&
      !(await askConfirm({
        title: "Fermer sans enregistrer ?",
        text: "Vos modifications seront perdues.",
        action: "Fermer",
        danger: true,
      }))
    )
      return;
    setDirty(false);
    setSelectedFile(null);
  };

  const breadcrumbs = cwd.split("/").filter(Boolean);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (!showHidden && e.name.startsWith(".")) return false;
      if (!q) return true;
      return e.name.toLowerCase().includes(q);
    });
    return [...list].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sortKey === "size") return b.size - a.size;
      if (sortKey === "type") {
        const ea = a.name.split(".").pop() ?? "";
        const eb = b.name.split(".").pop() ?? "";
        return ea.localeCompare(eb) || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });
  }, [entries, search, showHidden, sortKey]);

  return (
    <div
      className="@container flex flex-col w-full h-full hz-app select-none"
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = e.shiftKey ? "move" : "copy";
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const payload = e.dataTransfer.getData("application/x-unkernel-file");
        if (payload) {
          try {
            const item = JSON.parse(payload);
            if (
              typeof item.path !== "string" ||
              !item.path.startsWith("/") ||
              typeof item.name !== "string" ||
              item.name.includes("/")
            )
              throw new Error("Référence de fichier invalide");
            const sourcePath = item.path;
            let target = cwd.replace(/\/$/, "") + "/" + item.name;
            if (target === sourcePath && e.shiftKey) return;
            if (entries.some((entry) => entry.path === target)) {
              const dot = item.name.lastIndexOf(".");
              const base = dot > 0 ? item.name.slice(0, dot) : item.name,
                ext = dot > 0 ? item.name.slice(dot) : "";
              target =
                cwd.replace(/\/$/, "") +
                "/" +
                base +
                " (copie " +
                Date.now() +
                ")" +
                ext;
            }
            const moving = e.shiftKey;
            void appRuntime
              .runPromise(
                Effect.either(
                  Effect.flatMap(GuestFsService, (fs) =>
                    moving
                      ? fs.rename(sourcePath, target)
                      : fs.copy(sourcePath, target),
                  ),
                ),
              )
              .then((result) => {
                if (result._tag === "Left")
                  wmStore.pushToast(
                    "Dépôt échoué",
                    result.left.message,
                    "error",
                  );
                else {
                  wmStore.pushToast(
                    moving ? "Fichier déplacé" : "Fichier copié",
                    target,
                    "success",
                  );
                  void loadDir(cwd, false);
                }
              });
          } catch (error) {
            wmStore.pushToast("Dépôt impossible", String(error), "error");
          }
          return;
        }
        void handleUploadFiles(e.dataTransfer.files);
      }}
    >
      <div className="flex h-11 pointer-coarse:h-14 shrink-0 items-center gap-1 border-b border-white/10 px-2">
        <Tool label="Emplacements" on={sidebarOpen} press={() => setSidebarOpen(!sidebarOpen)}><PanelLeft /></Tool>
        <Tool label="Retour" off={histIdx <= 0} press={goBack}><ArrowLeft /></Tool>
        <span className="hidden @2xl:contents">
          <Tool label="Suivant" off={histIdx >= history.length - 1} press={goForward}><ArrowRight /></Tool>
        </span>
        <Tool label="Dossier parent" off={cwd === "/"} press={goUp}><ArrowUp /></Tool>
        {searchOpen ? (
          <input
            autoFocus
            type="search"
            aria-label="Filtrer ce dossier"
            placeholder="Filtrer ce dossier"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeSearch();
            }}
            className="h-8 pointer-coarse:h-11 min-w-0 flex-1 rounded-lg bg-white/8 px-3 text-[13px]"
          />
        ) : editingPath ? (
          <input
            autoFocus
            aria-label="Chemin du dossier"
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            onBlur={() => setEditingPath(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setEditingPath(false);
                void loadDir(pathDraft, true);
              }
              if (e.key === "Escape") setEditingPath(false);
            }}
            className="h-8 min-w-0 flex-1 rounded-lg bg-white/8 px-3 font-mono text-[13px]"
          />
        ) : (
          <nav
            aria-label="Dossier actuel"
            title="Double-cliquez pour saisir un chemin"
            onDoubleClick={() => {
              setPathDraft(cwd);
              setEditingPath(true);
            }}
            className="no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto px-1 text-[13px]"
          >
            <span className="contents @max-lg:hidden">
              {breadcrumbs.slice(0, -1).map((part, i) => (
                <React.Fragment key={i}>
                  <button
                    type="button"
                    onClick={() => void loadDir("/" + breadcrumbs.slice(0, i + 1).join("/"), true)}
                    className="shrink-0 rounded-md px-1.5 py-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                  >
                    {part}
                  </button>
                  <span className="text-zinc-500">/</span>
                </React.Fragment>
              ))}
            </span>
            <strong className="truncate px-1.5 font-semibold text-zinc-100">
              {breadcrumbs.at(-1) ?? "Système Linux"}
            </strong>
          </nav>
        )}
        <Tool
          label={searchOpen ? "Fermer le filtre" : "Filtrer ce dossier"}
          press={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
        >
          {searchOpen ? <X /> : <Search />}
        </Tool>
        <Tool label="Ajouter" press={(e) => setMenu({ kind: "add", ...below(e) })}><Plus /></Tool>
        <Tool label="Plus d’actions" press={(e) => setMenu({ kind: "more", ...below(e) })}><Ellipsis /></Tool>
        <input
          ref={uploadInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {menu && (
        <ActionMenu
          label={menu.kind === "add" ? "Ajouter ici" : (breadcrumbs.at(-1) ?? "Système Linux")}
          at={menu}
          close={() => setMenu(null)}
          actions={
            menu.kind === "add"
              ? [
                  { icon: Upload, label: "Envoyer des fichiers", run: () => uploadInputRef.current?.click() },
                  { icon: FolderPlus, label: "Nouveau dossier", run: () => void handleCreate("dir") },
                  { icon: FilePlus2, label: "Nouveau fichier", run: () => void handleCreate("file") },
                  "showDirectoryPicker" in window && {
                    icon: Laptop,
                    label: "Relier un dossier de cet ordinateur",
                    run: () =>
                      void hostMountManager.mountLocalFolder().then((m) => {
                        if (m) void loadDir(m.mountPath, true);
                      }),
                  },
                ]
              : [
                  { icon: Terminal, label: "Ouvrir un terminal ici", run: () => wmStore.openTerminalInDir(cwd) },
                  { icon: Code2, label: "Ouvrir dans l’éditeur", run: () => wmStore.openDirInIde(cwd) },
                  { icon: Bot, label: "Confier à un agent", run: () => wmStore.openDirInStudio(cwd) },
                  { icon: FolderGit2, label: "Ouvrir dans Git", run: () => wmStore.openDirInGit(cwd) },
                  { icon: Star, label: "Projet actif", on: cwd === wm.activeWorkspaceDir, run: () => wmStore.setWorkspaceDir(cwd) },
                  { icon: LayoutGrid, label: "Afficher en grille", on: viewMode === "grid", run: () => setViewMode(viewMode === "grid" ? "list" : "grid") },
                  { icon: ArrowDownAZ, label: "Trier par taille", on: sortKey === "size", run: () => setSortKey(sortKey === "size" ? "name" : "size") },
                  { icon: ArrowDownAZ, label: "Trier par type", on: sortKey === "type", run: () => setSortKey(sortKey === "type" ? "name" : "type") },
                  { icon: Eye, label: "Fichiers cachés", on: showHidden, run: () => setShowHidden(!showHidden) },
                  { icon: RefreshCw, label: "Actualiser", run: () => void loadDir(cwd, false) },
                ]
          }
        />
      )}

      {clipboard && (
        <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-white/5 px-3 py-1.5 text-[13px]">
          <span className="min-w-0 flex-1 truncate">
            {clipboard.entry.name}, à {clipboard.mode === "cut" ? "déplacer" : "copier"}
          </span>
          <button type="button" onClick={() => void handlePaste()} className="hz-btn hz-btn-primary">
            <Clipboard size={16} />
            {clipboard.mode === "cut" ? "Déplacer ici" : "Coller ici"}
          </button>
          <Tool label="Annuler" press={() => setClipboard(null)}><X /></Tool>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && (
          <>
            <button
              type="button"
              aria-label="Fermer les emplacements"
              onClick={() => setSidebarOpen(false)}
              className="absolute inset-0 z-10 bg-black/50 @2xl:hidden"
            />
            <nav
              aria-label="Emplacements"
              className="absolute inset-y-0 left-0 z-20 w-64 shrink-0 space-y-4 overflow-y-auto border-r border-white/10 bg-(--hz-app) p-2 @2xl:relative @2xl:w-48"
            >
              <Places title="Emplacements" items={PLACES} cwd={cwd} go={goPlace} />
              <Places
                title="Projets"
                items={projects.map((path) => ({ path, label: path.split("/").pop() ?? path, icon: Folder }))}
                cwd={cwd}
                go={goPlace}
              />
              <Places
                title="Dossiers de cet ordinateur"
                items={hostMounts.map((m) => ({ path: m.mountPath, label: m.name, icon: Laptop }))}
                cwd={cwd}
                go={goPlace}
              />
            </nav>
          </>
        )}

        <div
          className={`min-w-0 flex-1 overflow-y-auto p-2 ${
            selectedFile ? "hidden border-r border-white/10 @2xl:block @2xl:max-w-[320px]" : ""
          } ${dragOver ? "bg-white/8" : ""}`}
        >
          {error && (
            <p role="alert" className="p-3 text-[13px] text-(--hz-danger)">{error}</p>
          )}
          {!loading && !error && filtered.length === 0 && (
            <div className="grid justify-items-center gap-4 px-6 py-14 text-center text-sm text-zinc-300">
              {search ? (
                <p>Aucun fichier ne contient « {search} ».</p>
              ) : (
                <>
                  <p>Ce dossier est vide.</p>
                  <button type="button" className="hz-btn hz-btn-primary" onClick={() => uploadInputRef.current?.click()}>
                    <Upload size={16} /> Envoyer des fichiers
                  </button>
                </>
              )}
            </div>
          )}
          <div className={viewMode === "grid" ? "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-1" : ""}>
            {filtered.map((entry) => {
              const grid = viewMode === "grid";
              const [Icon, color] = fileIcon(entry);
              return (
                <div
                  key={entry.path}
                  className={`group relative rounded-lg ${
                    selectedFile?.path === entry.path ? "bg-white/12" : "hover:bg-white/6"
                  }`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData(
                      "application/x-unkernel-file",
                      JSON.stringify({
                        path: entry.path,
                        name: entry.name,
                        isDir: entry.isDir,
                        windowId: session?.id,
                      }),
                    );
                    e.dataTransfer.setData("text/plain", entry.path);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setCtxMenu({ x: e.clientX, y: e.clientY, entry });
                  }}
                >
                  <button
                    type="button"
                    title={entry.mtime}
                    onClick={() => void openEntry(entry)}
                    onKeyDown={(e) => {
                      if (e.key === "F2") void handleRename(entry);
                      if (e.key === "Delete") void handleDelete(entry);
                    }}
                    className={
                      grid
                        ? "flex w-full flex-col items-center gap-2 px-2 py-4 text-center"
                        : "flex min-h-9 w-full items-center gap-3 px-2.5 pr-11 text-left pointer-coarse:min-h-13 pointer-coarse:pr-13"
                    }
                  >
                    <Icon className={`shrink-0 ${color} ${grid ? "h-9 w-9" : "h-[18px] w-[18px] pointer-coarse:h-6 pointer-coarse:w-6"}`} strokeWidth={1.6} />
                    <span className={`min-w-0 truncate text-[13px] text-zinc-100 pointer-coarse:text-[15px] ${grid ? "w-full" : "flex-1"}`}>
                      {entry.name}
                    </span>
                    {entry.gitStatus && (
                      <span title="Modifié depuis la dernière version Git" className="text-xs text-(--hz-warn)">modifié</span>
                    )}
                    {!entry.isDir && <span className="shrink-0 text-xs tabular-nums text-zinc-400">{formatSize(entry.size)}</span>}
                  </button>
                  {!grid && (
                    <button
                      type="button"
                      aria-label={`Actions pour ${entry.name}`}
                      onClick={(e) => setCtxMenu({ ...below(e), entry })}
                      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-zinc-400 opacity-0 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:w-12 pointer-coarse:opacity-100"
                    >
                      <Ellipsis className="h-[18px] w-[18px]" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {selectedFile && (
          <div className="flex-1 flex flex-col min-w-0 bg-(--hz-app-well)">
            <div className="flex min-h-11 shrink-0 items-center gap-1 border-b border-white/10 px-2">
              <Tool label="Fermer le fichier" press={() => void closeFile()}><ArrowLeft /></Tool>
              <strong className="min-w-0 flex-1 truncate text-[13px] font-semibold">{selectedFile.name}</strong>
              {!imagePreviewUrl && (
                <>
                  <Tool label="Ouvrir dans l’éditeur" press={() => wmStore.openFileInIde(selectedFile.path)}><Code2 /></Tool>
                  {(dirty || saving) && (
                    <button type="button" disabled={saving} onClick={() => void handleSave()} className="hz-btn hz-btn-primary" title="⌘S">
                      <Save size={16} /> Enregistrer
                    </button>
                  )}
                </>
              )}
              {imagePreviewUrl && <Tool label="Télécharger" press={() => void handleDownload(selectedFile)}><Download /></Tool>}
            </div>

            {imagePreviewUrl ? (
              <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-auto">
                <img
                  src={imagePreviewUrl}
                  alt={selectedFile.name}
                  className="max-h-full max-w-full rounded-lg object-contain"
                />
              </div>
            ) : (
              <textarea
                value={editorText}
                onChange={(e) => {
                  setEditorText(e.target.value);
                  setDirty(true);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    void handleSave();
                  }
                }}
                spellCheck={false}
                aria-label={`Contenu de ${selectedFile.name}`}
                className="flex-1 w-full p-3 bg-transparent text-[13px] font-mono text-zinc-200 leading-relaxed outline-none resize-none select-text"
              />
            )}
          </div>
        )}
      </div>

      {ctxMenu && (
        <ActionMenu
          label={ctxMenu.entry.name}
          at={ctxMenu}
          close={() => setCtxMenu(null)}
          actions={[
            ctxMenu.entry.isDir && { icon: Terminal, label: "Ouvrir un terminal ici", run: () => wmStore.openTerminalInDir(ctxMenu.entry.path) },
            ctxMenu.entry.isDir && { icon: Star, label: "Définir comme projet actif", run: () => wmStore.setWorkspaceDir(ctxMenu.entry.path) },
            {
              icon: Code2,
              label: "Ouvrir dans l’éditeur",
              run: () => (ctxMenu.entry.isDir ? wmStore.openDirInIde(ctxMenu.entry.path) : wmStore.openFileInIde(ctxMenu.entry.path)),
            },
            (IMAGE_RE.test(ctxMenu.entry.name) || MEDIA_STUDIO_RE.test(ctxMenu.entry.name)) && {
              icon: Film,
              label: "Ouvrir dans Médias",
              run: () => wmStore.openFileInMedia(ctxMenu.entry.path),
            },
            /\.ipynb$/i.test(ctxMenu.entry.name) && {
              icon: BookOpen,
              label: "Ouvrir dans le carnet de calcul",
              run: () => wmStore.openFileInNotebook(ctxMenu.entry.path),
            },
            !ctxMenu.entry.isDir && { icon: Download, label: "Télécharger", run: () => void handleDownload(ctxMenu.entry) },
            { icon: Pencil, label: "Renommer", run: () => void handleRename(ctxMenu.entry) },
            { icon: Copy, label: "Copier", run: () => setClipboard({ mode: "copy", entry: ctxMenu.entry }) },
            { icon: Scissors, label: "Déplacer", run: () => setClipboard({ mode: "cut", entry: ctxMenu.entry }) },
            { icon: Trash2, label: "Supprimer", danger: true, run: () => void handleDelete(ctxMenu.entry) },
          ]}
        />
      )}
    </div>
  );
};
