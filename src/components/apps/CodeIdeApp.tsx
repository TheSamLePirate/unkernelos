import {
  useAppSurface,
  useSurfaceRevision,
  WindowSessionContext,
} from "../../core/app-surface-registry.tsx";
import { Effect } from "effect";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Ellipsis,
  FilePlus,
  FileSearch,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Minus,
  PanelLeft,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Replace,
  Save,
  Search,
  TerminalSquare,
  Trash2,
  WrapText,
  X,
} from "lucide-react";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { FsEntry } from "../../core/fs-service.ts";
import {
  appRuntime,
  GuestFsService,
  SettingsService,
  useSubscriptionRef,
  VmService,
} from "../../core/runtime.ts";
import { DEFAULT_UNKERNEL_CONFIG } from "../../core/schema.ts";
import { useIsMobile } from "../../core/use-viewport.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm, askText } from "../horizon/ask.ts";
import { Tool } from "../horizon/Tool.tsx";
import {
  KittyTerminalPane,
  type KittyTerminalHandle,
} from "./KittyTerminalPane.tsx";

interface OpenTab {
  readonly path: string;
  readonly name: string;
  readonly content: string;
  readonly savedContent: string;
}

interface SearchHit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

function detectLanguage(path: string): string {
  const base = path.split("/").pop()?.toLowerCase() ?? "";
  if (base === "dune" || base === "dune-project") return "ocaml";
  if (base === "cargo.toml") return "yaml";
  const ext = base.split(".").pop() ?? "";
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    mjs: "javascript",
    py: "python",
    rs: "rust",
    ml: "ocaml",
    mli: "ocaml",
    mll: "ocaml",
    mly: "ocaml",
    toml: "yaml",
    go: "go",
    json: "json",
    ipynb: "json",
    html: "html",
    css: "css",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    md: "markdown",
    yml: "yaml",
    yaml: "yaml",
    wgsl: "wgsl",
    glsl: "glsl",
    c: "c",
    cpp: "cpp",
    h: "c",
    sql: "sql",
  };
  return map[ext] ?? "text";
}

const KEYWORDS = new Set([
  "import",
  "export",
  "from",
  "default",
  "const",
  "let",
  "var",
  "function",
  "return",
  "if",
  "else",
  "for",
  "while",
  "switch",
  "case",
  "break",
  "continue",
  "async",
  "await",
  "try",
  "catch",
  "finally",
  "throw",
  "new",
  "class",
  "extends",
  "interface",
  "type",
  "enum",
  "readonly",
  "public",
  "private",
  "protected",
  "true",
  "false",
  "null",
  "undefined",
  "def",
  "lambda",
  "with",
  "as",
  "pass",
  "elif",
  "yield",
  // Rust
  "fn",
  "pub",
  "struct",
  "impl",
  "trait",
  "where",
  "match",
  "use",
  "mod",
  "mut",
  "ref",
  "move",
  "loop",
  "crate",
  "self",
  "Self",
  "unsafe",
  "dyn",
  "extern",
  "in",
  // OCaml
  "rec",
  "fun",
  "of",
  "then",
  "begin",
  "end",
  "module",
  "sig",
  "open",
  "val",
  "and",
  "or",
  "not",
  "exception",
  "raise",
  "when",
  "do",
  "done",
  "to",
  "downto",
  "functor",
  "include",
  // Go / SQL
  "package",
  "func",
  "defer",
  "go",
  "select",
  "chan",
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "CREATE",
  "TABLE",
]);

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlightCode(code: string, lang: string): string {
  if (lang === "text") return escapeHtml(code);
  const lines = code.split("\n");
  return lines
    .map((line) => {
      // Comments first
      if (
        (lang === "python" || lang === "bash" || lang === "yaml") &&
        /^\s*#/.test(line)
      ) {
        return `<span class="text-zinc-500 italic">${escapeHtml(line)}</span>`;
      }
      if (lang === "ocaml" && /^\s*\(\*.*\*\)?\s*$/.test(line)) {
        return `<span class="text-zinc-500 italic">${escapeHtml(line)}</span>`;
      }
      if (/^\s*\/\//.test(line)) {
        return `<span class="text-zinc-500 italic">${escapeHtml(line)}</span>`;
      }

      let out = "";
      let i = 0;
      while (i < line.length) {
        const ch = line[i]!;
        // Inline // comment
        if (
          ch === "/" &&
          line[i + 1] === "/" &&
          lang !== "html" &&
          lang !== "css"
        ) {
          out += `<span class="text-zinc-500 italic">${escapeHtml(line.slice(i))}</span>`;
          break;
        }
        // Strings
        if (ch === '"' || ch === "'" || ch === "`") {
          const quote = ch;
          let j = i + 1;
          while (j < line.length) {
            if (line[j] === "\\") j += 2;
            else if (line[j] === quote) {
              j++;
              break;
            } else j++;
          }
          out += `<span class="text-emerald-300">${escapeHtml(line.slice(i, j))}</span>`;
          i = j;
          continue;
        }
        // Numbers
        if (
          /[0-9]/.test(ch) &&
          (i === 0 || !/[a-zA-Z0-9_$]/.test(line[i - 1]!))
        ) {
          let j = i;
          while (j < line.length && /[0-9._xXa-fA-F]/.test(line[j]!)) j++;
          out += `<span class="text-amber-300">${escapeHtml(line.slice(i, j))}</span>`;
          i = j;
          continue;
        }
        // Identifiers / Keywords / Types
        if (/[a-zA-Z_$]/.test(ch)) {
          let j = i;
          while (j < line.length && /[a-zA-Z0-9_$]/.test(line[j]!)) j++;
          const word = line.slice(i, j);
          if (KEYWORDS.has(word)) {
            out += `<span class="text-fuchsia-400 font-medium">${escapeHtml(word)}</span>`;
          } else if (/^[A-Z][a-zA-Z0-9_]*$/.test(word)) {
            out += `<span class="text-cyan-300">${escapeHtml(word)}</span>`;
          } else if (line[j] === "(") {
            out += `<span class="text-sky-300">${escapeHtml(word)}</span>`;
          } else {
            out += escapeHtml(word);
          }
          i = j;
          continue;
        }
        // HTML tags
        if (
          ch === "<" &&
          (lang === "html" || lang === "tsx" || lang === "jsx")
        ) {
          const m = /^<\/?[a-zA-Z][a-zA-Z0-9.-]*/.exec(line.slice(i));
          if (m) {
            out += `<span class="text-rose-400">${escapeHtml(m[0])}</span>`;
            i += m[0].length;
            continue;
          }
        }
        out += escapeHtml(ch);
        i++;
      }
      return out;
    })
    .join("\n");
}

function fileDotColor(name: string): string {
  const lower = name.toLowerCase();
  if (lower === "cargo.toml" || lower.endsWith(".rs")) return "bg-orange-500";
  if (
    lower === "dune" ||
    lower === "dune-project" ||
    lower.endsWith(".ml") ||
    lower.endsWith(".mli")
  ) {
    return "bg-amber-500";
  }
  const ext = lower.split(".").pop() ?? "";
  if (ext === "ts" || ext === "tsx") return "bg-sky-400";
  if (ext === "js" || ext === "jsx") return "bg-amber-400";
  if (ext === "py" || ext === "ipynb") return "bg-emerald-400";
  if (ext === "json") return "bg-yellow-300";
  if (ext === "css") return "bg-fuchsia-400";
  if (ext === "html") return "bg-orange-400";
  if (ext === "md") return "bg-cyan-300";
  if (ext === "sql") return "bg-teal-400";
  return "bg-zinc-400";
}

export const CodeIdeApp: React.FC<{ windowFocused?: boolean }> = ({
  windowFocused = true,
}) => {
  const wm = useWm();
  const session = React.useContext(WindowSessionContext);
  const cfg = useSubscriptionRef(
    Effect.map(SettingsService, (s) => s.configRef),
    DEFAULT_UNKERNEL_CONFIG,
  );

  const isMobile = useIsMobile();
  const [rootDir, setRootDir] = useState(
    wm.activeWorkspaceDir || "/home/user/workspace",
  );
  // With no file open the list is the screen; opening one closes it on a phone.
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarMode, setSidebarMode] = useState<"tree" | "search">("tree");
  const [dirMap, setDirMap] = useState<Record<string, readonly FsEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [showTerminal, setShowTerminal] = useState(!isMobile);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });
  const [saving, setSaving] = useState(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [editorFontSize, setEditorFontSize] = useState(isMobile ? 14 : 13);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    entry?: FsEntry;
  } | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [allProjectFiles, setAllProjectFiles] = useState<readonly string[]>([]);

  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const termRef = useRef<KittyTerminalHandle | null>(null);

  const activeTab = tabs.find((t) => t.path === activePath) ?? null;
  useEffect(() => {
    const path = session?.props?.documentPath;
    if (typeof path === "string" && path !== activePath) void openFile(path);
  }, [session?.props?.documentPath]);
  useEffect(() => {
    if (session && activePath && session.props?.documentPath !== activePath)
      wmStore.updateWindowProps(session.id, { documentPath: activePath });
  }, [activePath]);
  const revision = useSurfaceRevision(
    activePath,
    activeTab?.content,
    activeTab?.savedContent,
    saving,
  );
  useAppSurface({
    document: activePath ?? rootDir,
    title: activeTab?.name,
    revision,
    status: "live",
    state: {
      document: activePath,
      content: activeTab?.content,
      dirty: activeTab?.content !== activeTab?.savedContent,
      cursor: cursorInfo,
    },
    actions: {
      save: {
        label: "Enregistrer le fichier actif",
        run: async () => {
          if (!(await saveActiveTab()))
            throw new Error("Échec de sauvegarde du fichier");
          return { path: activePath };
        },
      },
    },
  });

  const commitRootDir = (nextDir: string) => {
    const clean = nextDir.trim().replace(/\/+/g, "/") || "/home/user/workspace";
    setRootDir(clean);
    wmStore.setWorkspaceDir(clean);
    void loadDirectory(clean);
    const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    termRef.current?.write(`cd ${sq(clean)}\n`);
  };

  // Global IDE keyboard shortcuts (⌘P Quick Open, ⌘F Find & Replace, ⌘⇧S Save All)
  useEffect(() => {
    if (!windowFocused) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "p") {
        e.preventDefault();
        void openQuickPicker();
      } else if (k === "f") {
        e.preventDefault();
        setFindOpen((v) => !v);
      } else if (k === "s" && e.shiftKey) {
        e.preventDefault();
        void saveAllTabs();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [windowFocused, rootDir, tabs]);

  const openQuickPicker = async () => {
    setQuickOpen(true);
    setQuickQuery("");
    const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(VmService, (vm) =>
          vm.execShell(
            `cd ${sq(rootDir)} && find . -maxdepth 4 -type f ! -path '*/.git/*' ! -path '*/node_modules/*' 2>/dev/null | sed 's|^\\./||' | sort | head -n 300`,
          ),
        ),
      ),
    );
    if (res._tag === "Right") {
      setAllProjectFiles(
        res.right.stdout
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
      );
    }
  };

  const saveAllTabs = async () => {
    const dirtyTabs = tabs.filter((t) => t.content !== t.savedContent);
    if (dirtyTabs.length === 0) return;
    setSaving(true);
    for (const t of dirtyTabs) {
      await appRuntime.runPromise(
        Effect.either(
          Effect.flatMap(GuestFsService, (fs) =>
            fs.writeFileText(t.path, t.content),
          ),
        ),
      );
    }
    await appRuntime.runPromise(
      Effect.either(Effect.flatMap(VmService, (vm) => vm.syncDisk())),
    );
    setSaving(false);
    setTabs((prev) => prev.map((t) => ({ ...t, savedContent: t.content })));
    wmStore.pushToast(
      "Tout est enregistré",
      `${dirtyTabs.length} fichier${dirtyTabs.length > 1 ? "s" : ""}`,
      "success",
    );
  };

  const findMatches = useMemo(() => {
    if (!activeTab || !findQuery) return [];
    const low = activeTab.content.toLowerCase();
    const q = findQuery.toLowerCase();
    const hits: number[] = [];
    let pos = low.indexOf(q);
    while (pos !== -1) {
      hits.push(pos);
      pos = low.indexOf(q, pos + Math.max(1, q.length));
    }
    return hits;
  }, [activeTab?.content, findQuery]);

  const jumpToMatch = (idx: number) => {
    if (!findMatches.length || !textareaRef.current) return;
    const safe =
      ((idx % findMatches.length) + findMatches.length) % findMatches.length;
    setFindIdx(safe);
    const start = findMatches[safe]!;
    const ta = textareaRef.current;
    ta.focus();
    ta.setSelectionRange(start, start + findQuery.length);
    const lineNum = ta.value.slice(0, start).split("\n").length;
    ta.scrollTop = Math.max(0, (lineNum - 5) * (editorFontSize * 1.6));
    syncScroll();
  };

  const replaceOne = () => {
    if (!activeTab || !findMatches.length) return;
    const safe =
      ((findIdx % findMatches.length) + findMatches.length) %
      findMatches.length;
    const start = findMatches[safe]!;
    const next =
      activeTab.content.slice(0, start) +
      replaceText +
      activeTab.content.slice(start + findQuery.length);
    updateActiveContent(next);
  };

  const replaceAll = () => {
    if (!activeTab || !findQuery) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const next = activeTab.content.replace(
      new RegExp(escaped, "gi"),
      replaceText,
    );
    updateActiveContent(next);
  };

  const loadDirectory = useCallback(async (dir: string) => {
    const res = await appRuntime.runPromise(
      Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.listDir(dir))),
    );
    if (res._tag === "Right") {
      setDirMap((prev) => ({ ...prev, [dir]: res.right }));
    }
  }, []);

  useEffect(() => {
    setExpandedDirs({ [rootDir]: true });
    void loadDirectory(rootDir);
  }, [rootDir, loadDirectory]);

  useEffect(() => {
    if (wm.activeWorkspaceDir && wm.activeWorkspaceDir !== rootDir) {
      setRootDir(wm.activeWorkspaceDir);
    }
  }, [wm.activeWorkspaceDir]);

  useEffect(() => {
    if (wm.ideOpenFilePath) {
      const target = wm.ideOpenFilePath;
      wmStore.clearIdeOpenFile();
      void openFile(target);
    }
  }, [wm.ideOpenFilePath]);

  const toggleDir = (dir: string) => {
    const next = !expandedDirs[dir];
    setExpandedDirs((prev) => ({ ...prev, [dir]: next }));
    if (next) void loadDirectory(dir);
  };

  const openFile = async (filePath: string, name?: string) => {
    const existing = tabs.find((t) => t.path === filePath);
    if (existing) {
      setActivePath(filePath);
      return;
    }
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.readFileText(filePath)),
      ),
    );
    if (res._tag === "Right") {
      const tab: OpenTab = {
        path: filePath,
        name: name || filePath.split("/").pop() || filePath,
        content: res.right,
        savedContent: res.right,
      };
      setTabs((prev) => [...prev, tab]);
      setActivePath(filePath);
      if (isMobile) setSidebarOpen(false);
    } else {
      wmStore.pushToast("Ouverture impossible", res.left.message, "error");
    }
  };

  const updateActiveContent = (next: string) => {
    if (!activePath) return;
    setTabs((prev) =>
      prev.map((t) => (t.path === activePath ? { ...t, content: next } : t)),
    );
  };

  const saveActiveTab = useCallback(async () => {
    if (!activeTab) return;
    setSaving(true);
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.gen(function* () {
          const fs = yield* GuestFsService;
          const vm = yield* VmService;
          yield* fs.writeFileText(activeTab.path, activeTab.content);
          yield* vm.syncDisk();
        }),
      ),
    );
    setSaving(false);
    if (res._tag === "Right") {
      setTabs((prev) =>
        prev.map((t) =>
          t.path === activeTab.path
            ? { ...t, savedContent: activeTab.content }
            : t,
        ),
      );
      wmStore.pushToast("Enregistré", activeTab.name, "success");
    } else {
      wmStore.pushToast("Enregistrement impossible", res.left.message, "error");
    }
    return res._tag === "Right";
  }, [activeTab]);

  const closeTab = (path: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.path !== path);
      if (activePath === path) {
        setActivePath(next[next.length - 1]?.path ?? null);
      }
      return next;
    });
  };

  const leaveTab = async (t: OpenTab) => {
    if (
      t.content === t.savedContent ||
      (await askConfirm({
        title: `Fermer ${t.name} sans enregistrer ?`,
        text: "Vos modifications seront perdues.",
        action: "Fermer",
        danger: true,
      }))
    )
      closeTab(t.path);
  };

  const createNewFile = async (baseDir = rootDir) => {
    const rel = await askText({ title: "Nouveau fichier", text: `Dans ${baseDir}`, action: "Créer" });
    if (!rel) return;
    const fullPath = `${baseDir}/${rel.trim()}`.replace(/\/+/g, "/");
    const parent = fullPath.split("/").slice(0, -1).join("/") || "/";
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.gen(function* () {
          const fs = yield* GuestFsService;
          yield* fs.mkdir(parent);
          yield* fs.createFile(fullPath);
        }),
      ),
    );
    if (res._tag === "Left") {
      wmStore.pushToast("Création impossible", res.left.message, "error");
      return;
    }
    await loadDirectory(baseDir);
    if (baseDir !== rootDir) await loadDirectory(rootDir);
    await openFile(fullPath);
  };

  const createNewFolder = async (baseDir = rootDir) => {
    const rel = await askText({ title: "Nouveau dossier", text: `Dans ${baseDir}`, action: "Créer" });
    if (!rel) return;
    const fullPath = `${baseDir}/${rel.trim()}`.replace(/\/+/g, "/");
    await appRuntime.runPromise(
      Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.mkdir(fullPath))),
    );
    await loadDirectory(baseDir);
    if (baseDir !== rootDir) await loadDirectory(rootDir);
  };

  const renameEntry = async (entry: FsEntry) => {
    const nextName = await askText({ title: `Renommer ${entry.name}`, value: entry.name, action: "Renommer" });
    if (!nextName?.trim() || nextName.trim() === entry.name) return;
    const parent = entry.path.split("/").slice(0, -1).join("/") || "/";
    const toPath = `${parent}/${nextName.trim()}`.replace(/\/+/g, "/");
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.rename(entry.path, toPath)),
      ),
    );
    if (res._tag === "Right") {
      setTabs((prev) =>
        prev.map((t) =>
          t.path === entry.path
            ? { ...t, path: toPath, name: nextName.trim() }
            : t,
        ),
      );
      if (activePath === entry.path) setActivePath(toPath);
      await loadDirectory(parent);
    } else {
      wmStore.pushToast("Nom impossible", res.left.message, "error");
    }
  };

  const deleteEntry = async (entry: FsEntry) => {
    const sure = await askConfirm({
      title: `Supprimer ${entry.name} ?`,
      text: "Il n’y a pas de corbeille.",
      action: "Supprimer",
      danger: true,
    });
    if (!sure) return;
    const parent = entry.path.split("/").slice(0, -1).join("/") || "/";
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.remove(entry.path)),
      ),
    );
    if (res._tag === "Right") {
      closeTab(entry.path);
      await loadDirectory(parent);
    } else {
      wmStore.pushToast("Suppression impossible", res.left.message, "error");
    }
  };

  const runActiveFile = () => {
    if (!activeTab) return;
    setShowTerminal(true);
    const ext = activeTab.name.split(".").pop()?.toLowerCase() ?? "";
    const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    let cmd = "";
    if (ext === "ts" || ext === "tsx" || ext === "js" || ext === "mjs") {
      cmd = `bun run ${sq(activeTab.path)}`;
    } else if (ext === "py") {
      cmd = `python3 ${sq(activeTab.path)}`;
    } else if (ext === "rs") {
      cmd = `[ -f Cargo.toml ] && cargo run || (rustc ${sq(activeTab.path)} -o /tmp/unkernel-rs-run && /tmp/unkernel-rs-run)`;
    } else if (ext === "ml") {
      cmd = `[ -f dune-project ] && dune exec -- ./bin/main.exe || ocaml ${sq(activeTab.path)}`;
    } else if (ext === "sql") {
      cmd = `sqlite3 -header -column :memory: < ${sq(activeTab.path)}`;
    } else if (ext === "sh") {
      cmd = `sh ${sq(activeTab.path)}`;
    } else {
      wmStore.pushToast(
        "Ce fichier ne se lance pas seul",
        "Ouvrez un terminal pour choisir la commande.",
        "info",
      );
      return;
    }
    setTimeout(() => {
      termRef.current?.write(`cd ${sq(rootDir)} && ${cmd}\n`);
      termRef.current?.focus();
    }, 120);
  };

  const runProjectSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(VmService, (vm) =>
          vm.execShell(
            `cd ${sq(rootDir)} && (command -v rg >/dev/null 2>&1 && rg -n --max-count 5 --max-filesize 256K -- ${sq(q)} . || grep -rn --exclude-dir=node_modules --exclude-dir=.git -- ${sq(q)} .) | head -n 60`,
          ),
        ),
      ),
    );
    setSearching(false);
    if (res._tag === "Right") {
      const hits: SearchHit[] = [];
      for (const raw of res.right.stdout.split("\n")) {
        const m = /^([^:]+):(\d+):(.*)$/.exec(raw);
        if (m) {
          const rel = m[1]!.replace(/^\.\//, "");
          hits.push({
            file: `${rootDir}/${rel}`.replace(/\/+/g, "/"),
            line: Number(m[2]),
            text: m[3]!.trim(),
          });
        }
      }
      setSearchHits(hits);
    }
  };

  const highlightedHtml = useMemo(() => {
    if (!activeTab) return "";
    return (
      highlightCode(activeTab.content, detectLanguage(activeTab.path)) + "\n"
    );
  }, [activeTab?.content, activeTab?.path]);

  const lineCount = useMemo(
    () => (activeTab ? activeTab.content.split("\n").length : 0),
    [activeTab?.content],
  );

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const updateCursor = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const before = ta.value.slice(0, ta.selectionStart);
    const lines = before.split("\n");
    setCursorInfo({
      line: lines.length,
      col: (lines[lines.length - 1]?.length ?? 0) + 1,
    });
  };

  const renderTree = (dir: string, depth = 0): React.ReactNode => {
    const entries = (dirMap[dir] ?? []).filter(
      (e) => e.name !== "node_modules" && e.name !== ".git",
    );
    return entries.map((entry) => {
      const expanded = Boolean(expandedDirs[entry.path]);
      const isSelected = activePath === entry.path;
      return (
        <div key={entry.path}>
          <div className={`group relative rounded-md ${isSelected ? "bg-white/12" : "hover:bg-white/6"}`}>
            <button
              type="button"
              aria-expanded={entry.isDir ? expanded : undefined}
              style={{ paddingLeft: 8 + depth * 14 }}
              onClick={() => (entry.isDir ? toggleDir(entry.path) : void openFile(entry.path, entry.name))}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, entry });
              }}
              className="flex min-h-7 w-full items-center gap-2 pr-9 text-left text-[13px] text-zinc-200 pointer-coarse:min-h-11 pointer-coarse:text-[15px]"
            >
              {entry.isDir ? (
                expanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              ) : (
                <span className={`mx-1 h-1.5 w-1.5 shrink-0 rounded-full ${fileDotColor(entry.name)}`} />
              )}
              <span className="truncate">{entry.name}</span>
            </button>
            <button
              type="button"
              aria-label={`Actions pour ${entry.name}`}
              onClick={(e) => setMenu({ ...below(e), entry })}
              className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-zinc-400 opacity-0 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:w-11 pointer-coarse:opacity-100"
            >
              <Ellipsis className="h-4 w-4" />
            </button>
          </div>
          {entry.isDir && expanded && renderTree(entry.path, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="@container flex flex-col w-full h-full bg-[#0c171d] select-none">
      <div className="flex h-11 pointer-coarse:h-14 shrink-0 items-center gap-1 border-b border-white/10 px-2">
        <Tool label="Fichiers du projet" on={sidebarOpen} press={() => setSidebarOpen(!sidebarOpen)}><PanelLeft /></Tool>
        <strong className="min-w-0 truncate px-1 text-[13px] font-semibold" title={rootDir}>
          {rootDir.split("/").pop() || "/"}
        </strong>
        <span className="flex-1" />
        {activeTab && (
          <>
            {activeTab.content !== activeTab.savedContent && (
              <button type="button" disabled={saving} title="⌘S" onClick={() => void saveActiveTab()} className="hz-btn hz-btn-primary">
                <Save size={16} />
                <span className="@max-sm:sr-only">Enregistrer</span>
              </button>
            )}
            <Tool label="Lancer ce fichier" press={runActiveFile}><Play /></Tool>
          </>
        )}
        <Tool label="Terminal" on={showTerminal} press={() => setShowTerminal(!showTerminal)}><TerminalSquare /></Tool>
        <Tool label="Plus d’actions" press={(e) => setMenu(below(e))}><Ellipsis /></Tool>
      </div>

      {menu && (
        <ActionMenu
          label={menu.entry?.name ?? "Éditeur"}
          at={menu}
          close={() => setMenu(null)}
          actions={
            menu.entry
              ? [
                  menu.entry.isDir && { icon: FilePlus, label: "Nouveau fichier ici", run: () => void createNewFile(menu.entry!.path) },
                  menu.entry.isDir && { icon: FolderPlus, label: "Nouveau dossier ici", run: () => void createNewFolder(menu.entry!.path) },
                  { icon: Pencil, label: "Renommer", run: () => void renameEntry(menu.entry!) },
                  { icon: Trash2, label: "Supprimer", danger: true, run: () => void deleteEntry(menu.entry!) },
                ]
              : [
                  { icon: FileSearch, label: "Aller à un fichier", keys: "⌘P", run: () => void openQuickPicker() },
                  activeTab && { icon: Replace, label: "Chercher et remplacer", keys: "⌘F", run: () => setFindOpen(true) },
                  { icon: FilePlus, label: "Nouveau fichier", run: () => void createNewFile(rootDir) },
                  { icon: FolderPlus, label: "Nouveau dossier", run: () => void createNewFolder(rootDir) },
                  {
                    icon: FolderOpen,
                    label: "Changer de dossier",
                    run: () =>
                      void askText({ title: "Dossier à ouvrir", value: rootDir, action: "Ouvrir" }).then((dir) => {
                        if (dir) commitRootDir(dir);
                      }),
                  },
                  { icon: RefreshCw, label: "Actualiser les fichiers", run: () => void loadDirectory(rootDir) },
                  { icon: WrapText, label: "Retour à la ligne", on: wordWrap, run: () => setWordWrap(!wordWrap) },
                  { icon: Plus, label: "Texte plus grand", run: () => setEditorFontSize((n) => Math.min(22, n + 1)) },
                  { icon: Minus, label: "Texte plus petit", run: () => setEditorFontSize((n) => Math.max(11, n - 1)) },
                  { icon: Bot, label: "Confier à un agent", run: () => wmStore.openDirInStudio(rootDir) },
                  { icon: FolderGit2, label: "Ouvrir dans Git", run: () => wmStore.openDirInGit(rootDir) },
                ]
          }
        />
      )}

      {/* Main Split: Sidebar | Editor + Terminal */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {/* Left Sidebar (Collapsible Drawer on Mobile) */}
        {sidebarOpen && (
          <aside className={`absolute inset-y-0 left-0 z-20 flex min-h-0 shrink-0 flex-col border-r border-white/10 bg-[#0f1b21] @2xl:relative @2xl:w-56 ${activeTab ? "w-72" : "w-full"}`}>
            <div className="grid grid-cols-2 p-1.5 gap-1 text-[13px]">
              <button
                type="button"
                onClick={() => setSidebarMode("tree")}
                className={`min-h-7 pointer-coarse:min-h-11 rounded-lg font-medium transition ${
                  sidebarMode === "tree"
                    ? "bg-white/12 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Fichiers
              </button>
              <button
                type="button"
                onClick={() => setSidebarMode("search")}
                className={`min-h-7 pointer-coarse:min-h-11 rounded-lg font-medium transition ${
                  sidebarMode === "search"
                    ? "bg-white/12 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Chercher
              </button>
            </div>

            {sidebarMode === "tree" ? (
              <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                {renderTree(rootDir)}
              </div>
            ) : (
              <div className="flex-1 flex flex-col min-h-0 p-2 space-y-2">
                <div className="flex gap-1">
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) =>
                      e.key === "Enter" && void runProjectSearch()
                    }
                    placeholder="Un mot dans le projet"
                    aria-label="Chercher dans le projet"
                    className="h-8 pointer-coarse:h-11 min-w-0 flex-1 rounded-lg bg-white/8 px-3 text-[13px] text-zinc-100"
                  />
                  <button
                    type="button"
                    aria-label="Chercher"
                    onClick={() => void runProjectSearch()}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/20 pointer-coarse:h-11 pointer-coarse:w-11"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto space-y-1">
                  {searching && (
                    <p className="text-[13px] text-zinc-400 px-1">
                      Recherche…
                    </p>
                  )}
                  {searchHits.map((h, i) => (
                    <button
                      key={`${h.file}:${h.line}:${i}`}
                      type="button"
                      onClick={() => void openFile(h.file)}
                      className="w-full rounded-lg p-2 text-left hover:bg-white/10"
                    >
                      <div className="flex items-center justify-between text-xs text-zinc-200">
                        <span className="truncate">
                          {h.file.replace(rootDir, "").replace(/^\//, "")}
                        </span>
                        <span className="text-zinc-400 ml-1">ligne {h.line}</span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-xs text-zinc-400">
                        {h.text}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Right: Tabs + Code Editor + Integrated Terminal */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          {tabs.length > 0 && (
            <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/10 px-1.5 py-1">
              {tabs.map((t) => (
                <div
                  key={t.path}
                  className={`flex h-7 shrink-0 items-center rounded-md text-[13px] pointer-coarse:h-11 ${
                    t.path === activePath ? "bg-white/12 text-white" : "text-zinc-400 hover:bg-white/6 hover:text-zinc-200"
                  }`}
                >
                  <button type="button" title={t.path} aria-current={t.path === activePath || undefined} onClick={() => setActivePath(t.path)} className="h-full pl-3">
                    {t.name}
                    {t.content !== t.savedContent && <span title="Pas encore enregistré" className="pl-1 text-(--hz-warn)">●</span>}
                  </button>
                  <button type="button" aria-label={`Fermer ${t.name}`} onClick={() => void leaveTab(t)} className="flex h-full w-7 items-center justify-center hover:text-white pointer-coarse:w-10">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* In-File Find & Replace Bar */}
          {findOpen && activeTab && (
            <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-black/60 border-b border-white/10 text-xs shrink-0">
              <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <input
                autoFocus
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  setFindIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter")
                    jumpToMatch(e.shiftKey ? findIdx - 1 : findIdx + 1);
                  if (e.key === "Escape") setFindOpen(false);
                }}
                placeholder="Chercher"
                aria-label="Chercher"
                className="h-8 pointer-coarse:h-11 min-w-0 flex-1 basis-32 rounded-lg bg-white/8 px-3 font-mono text-[13px] text-white"
              />
              <span className="min-w-[36px] text-xs tabular-nums text-zinc-400">
                {findMatches.length > 0
                  ? `${(findIdx % findMatches.length) + 1}/${findMatches.length}`
                  : "0"}
              </span>
              <button
                type="button"
                aria-label="Précédent"
                onClick={() => jumpToMatch(findIdx - 1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 pointer-coarse:h-11 pointer-coarse:w-11"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Suivant"
                onClick={() => jumpToMatch(findIdx + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 pointer-coarse:h-11 pointer-coarse:w-11"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              <input
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="Remplacer par"
                aria-label="Remplacer par"
                className="h-8 pointer-coarse:h-11 min-w-0 flex-1 basis-32 rounded-lg bg-white/8 px-3 font-mono text-[13px] text-white"
              />
              <button
                type="button"
                onClick={replaceOne}
                disabled={!findMatches.length}
                className="hz-btn"
              >
                Remplacer
              </button>
              <button
                type="button"
                onClick={replaceAll}
                disabled={!findMatches.length}
                className="hz-btn"
              >
                Tout
              </button>
              <button
                type="button"
                aria-label="Fermer la recherche"
                onClick={() => setFindOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 pointer-coarse:h-11 pointer-coarse:w-11"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Code Editor Surface */}
          <div className="flex-1 min-h-0 relative flex overflow-hidden bg-[#0b1419]">
            {activeTab ? (
              <>
                {/* Line Numbers Gutter */}
                <div
                  ref={gutterRef}
                  style={{ fontSize: `${editorFontSize}px` }}
                  className="w-11 shrink-0 overflow-hidden py-3 pr-2.5 text-right font-mono leading-[1.6] text-zinc-500 select-none @max-md:w-9 @max-md:pr-1.5"
                >
                  {Array.from({ length: Math.max(1, lineCount) }, (_, i) => (
                    <div key={i}>{i + 1}</div>
                  ))}
                </div>

                {/* Syntax Highlight Layer + Transparent Editable Textarea */}
                <div className="relative flex-1 min-w-0 overflow-hidden">
                  <pre
                    ref={preRef}
                    aria-hidden="true"
                    style={{ fontSize: `${editorFontSize}px` }}
                    className={`absolute inset-0 m-0 p-3 font-mono leading-[1.6] overflow-hidden pointer-events-none text-zinc-100 ${
                      wordWrap
                        ? "whitespace-pre-wrap break-words"
                        : "whitespace-pre"
                    }`}
                    dangerouslySetInnerHTML={{ __html: highlightedHtml }}
                  />
                  <textarea
                    ref={textareaRef}
                    value={activeTab.content}
                    onChange={(e) => {
                      updateActiveContent(e.target.value);
                      updateCursor();
                    }}
                    onScroll={syncScroll}
                    onKeyUp={updateCursor}
                    onClick={updateCursor}
                    onKeyDown={(e) => {
                      if (
                        (e.metaKey || e.ctrlKey) &&
                        e.key.toLowerCase() === "s"
                      ) {
                        e.preventDefault();
                        void saveActiveTab();
                        return;
                      }
                      if (e.key === "Tab") {
                        e.preventDefault();
                        const ta = e.currentTarget;
                        const s = ta.selectionStart;
                        const end = ta.selectionEnd;
                        const next =
                          ta.value.slice(0, s) + "  " + ta.value.slice(end);
                        updateActiveContent(next);
                        requestAnimationFrame(() => {
                          ta.selectionStart = ta.selectionEnd = s + 2;
                        });
                      }
                    }}
                    aria-label={`Code de ${activeTab.name}`}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoComplete="off"
                    autoCorrect="off"
                    style={{ fontSize: `${editorFontSize}px` }}
                    className={`relative w-full h-full m-0 p-3 bg-transparent text-transparent caret-(--hz-accent) font-mono leading-[1.6] overflow-auto outline-none resize-none select-text ${
                      wordWrap
                        ? "whitespace-pre-wrap break-words"
                        : "whitespace-pre"
                    }`}
                  />
                </div>
              </>
            ) : (
              <div className="grid flex-1 place-content-center justify-items-center gap-4 p-6 text-center">
                <p className="text-sm text-zinc-300">Choisissez un fichier dans la liste, ou créez-en un.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" className="hz-btn hz-btn-primary" onClick={() => void createNewFile(rootDir)}>
                    <FilePlus size={16} /> Nouveau fichier
                  </button>
                  <button type="button" className="hz-btn" onClick={() => void openQuickPicker()}>
                    <FileSearch size={16} /> Aller à un fichier
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Integrated Bottom Terminal */}
          {showTerminal && (
            <div className="flex h-[42%] min-h-40 shrink-0 flex-col border-t border-white/12">
              <div className="flex-1 min-h-0">
                <KittyTerminalPane
                  themeId={cfg.kittyTheme}
                  fontSize={12}
                  preferWebGpu={cfg.webgpuTerminal}
                  cwd={rootDir}
                  focused={windowFocused && !activeTab}
                  onReady={(h) => {
                    termRef.current = h;
                  }}
                />
              </div>
            </div>
          )}

          {activeTab && (
            <div className="flex shrink-0 justify-between gap-3 border-t border-white/10 px-3 py-1 text-xs text-zinc-400 [[data-keyboard]_&]:hidden">
              <span className="truncate">{activeTab.path.replace(rootDir + "/", "")}</span>
              <span className="shrink-0 tabular-nums">
                Ligne {cursorInfo.line}, colonne {cursorInfo.col}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Quick Open File Modal (⌘P) */}
      {quickOpen && (
        <div
          onClick={() => setQuickOpen(false)}
          className="absolute inset-0 z-40 bg-black/55 flex items-start justify-center pt-14 px-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#17252c] overflow-hidden shadow-2xl"
          >
            <div className="flex items-center gap-2 px-3 py-2.5 border-b border-white/10">
              <FileSearch className="w-4 h-4 text-zinc-400" />
              <input
                autoFocus
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuickOpen(false);
                  if (e.key === "Enter") {
                    const first = allProjectFiles.find((f) =>
                      f.toLowerCase().includes(quickQuery.trim().toLowerCase()),
                    );
                    if (first) {
                      setQuickOpen(false);
                      void openFile(`${rootDir}/${first}`.replace(/\/+/g, "/"));
                    }
                  }
                }}
                placeholder="Nom du fichier"
                aria-label="Nom du fichier"
                className="h-8 flex-1 bg-transparent text-[15px] text-white outline-none"
              />
            </div>
            <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
              {allProjectFiles
                .filter(
                  (f) =>
                    !quickQuery.trim() ||
                    f.toLowerCase().includes(quickQuery.trim().toLowerCase()),
                )
                .slice(0, 40)
                .map((rel) => (
                  <button
                    key={rel}
                    type="button"
                    onClick={() => {
                      setQuickOpen(false);
                      void openFile(`${rootDir}/${rel}`.replace(/\/+/g, "/"));
                    }}
                    className="w-full flex items-center gap-2 min-h-9 pointer-coarse:min-h-11 px-2.5 rounded-lg hover:bg-white/10 text-left text-[13px] text-zinc-200"
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${fileDotColor(rel)}`}
                    />
                    <span className="truncate">{rel}</span>
                  </button>
                ))}
              {allProjectFiles.length === 0 && (
                <div className="p-4 text-center text-xs text-zinc-500">
                  Aucun fichier dans ce dossier
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
