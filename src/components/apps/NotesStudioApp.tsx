import {
  useAppSurface,
  useSurfaceRevision,
  WindowSessionContext,
} from "../../core/app-surface-registry.tsx";
import { Effect } from "effect";
import {
  ArrowLeft, Bold, CheckSquare, Code, Columns2, Download, Eye, FilePlus2, Heading, Italic, List, MoreHorizontal, PencilLine, Quote, Trash2,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { appRuntime, GuestFsService, VmService } from "../../core/runtime.ts";
import { useIsMobile } from "../../core/use-viewport.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm, askText } from "../horizon/ask.ts";
import { Tool } from "../horizon/Tool.tsx";

interface NoteEntry {
  readonly name: string;
  readonly path: string;
  readonly mtime: string;
}

const NOTES_DIR = "/home/user/notes";

const WELCOME_NOTE = `# Bienvenue dans vos notes

Écrivez ici, tout s’enregistre seul.

## Quelques exemples
- [x] Ouvrir l’app Notes
- [ ] Cocher cette case
- [ ] Créer ma première note

> Un titre commence par #, une liste par un tiret, et **le gras** s’entoure de deux étoiles.
`;

function renderInline(text: string): React.ReactNode {
  const tokens = text.split(
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|\[[^\]]+\]\([^)]+\))/g,
  );
  return tokens.map((tok, i) => {
    if (tok.startsWith("`") && tok.endsWith("`")) {
      return (
        <code
          key={i}
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[0.88em] text-zinc-100"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("**") && tok.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith("*") && tok.endsWith("*")) {
      return (
        <em key={i} className="italic text-zinc-200">
          {tok.slice(1, -1)}
        </em>
      );
    }
    if (tok.startsWith("~~") && tok.endsWith("~~")) {
      return (
        <del key={i} className="line-through text-zinc-400">
          {tok.slice(2, -2)}
        </del>
      );
    }
    const linkM = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
    if (linkM) {
      return (
        <a
          key={i}
          href={linkM[2]}
          target="_blank"
          rel="noreferrer"
          className="text-(--hz-accent) underline underline-offset-2"
        >
          {linkM[1]}
        </a>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const MarkdownPreview: React.FC<{
  content: string;
  onToggleCheckbox: (lineIndex: number) => void;
}> = ({ content, onToggleCheckbox }) => {
  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Fenced code block
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i++;
      }
      blocks.push(
        <div
          key={`code-${i}`}
          className="my-3 overflow-hidden rounded-lg bg-(--hz-app-well)"
        >
          <pre className="overflow-x-auto p-3 font-mono text-[13px] leading-relaxed text-zinc-200">
            {codeLines.join("\n")}
          </pre>
        </div>,
      );
      i++;
      continue;
    }

    if (/^###\s+/.test(line)) {
      blocks.push(
        <h3 key={i} className="mt-5 mb-1.5 text-base font-semibold text-zinc-50">
          {renderInline(line.replace(/^###\s+/, ""))}
        </h3>,
      );
    } else if (/^##\s+/.test(line)) {
      blocks.push(
        <h2
          key={i}
          className="mt-6 mb-2 text-lg font-semibold text-zinc-50"
        >
          {renderInline(line.replace(/^##\s+/, ""))}
        </h2>,
      );
    } else if (/^#\s+/.test(line)) {
      blocks.push(
        <h1
          key={i}
          className="mt-1 mb-3 text-2xl font-semibold tracking-tight text-zinc-50"
        >
          {renderInline(line.replace(/^#\s+/, ""))}
        </h1>,
      );
    } else if (/^>\s?/.test(line)) {
      blocks.push(
        <blockquote
          key={i}
          className="my-3 border-l-2 border-(--hz-accent) pl-3 text-zinc-300"
        >
          {renderInline(line.replace(/^>\s?/, ""))}
        </blockquote>,
      );
    } else if (/^[-*]\s+\[([ xX])\]\s+/.test(line)) {
      const checked = /^[-*]\s+\[[xX]\]/.test(line);
      const lineIdx = i;
      const text = line.replace(/^[-*]\s+\[[ xX]\]\s+/, "");
      blocks.push(
        <label
          key={i}
          className="my-1 flex cursor-pointer items-start gap-2.5 pointer-coarse:min-h-9"
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggleCheckbox(lineIdx)}
            className="mt-1 h-4 w-4 shrink-0 accent-(--hz-accent) pointer-coarse:h-5 pointer-coarse:w-5"
          />
          <span className={checked ? "line-through text-zinc-400" : ""}>
            {renderInline(text)}
          </span>
        </label>,
      );
    } else if (/^[-*]\s+/.test(line)) {
      blocks.push(
        <div
          key={i}
          className="my-1 flex items-start gap-2.5 pl-1"
        >
          <span className="text-(--hz-accent)">•</span>
          <span>{renderInline(line.replace(/^[-*]\s+/, ""))}</span>
        </div>,
      );
    } else if (/^---+$/.test(line.trim())) {
      blocks.push(<hr key={i} className="my-4 border-white/10" />);
    } else if (line.trim()) {
      blocks.push(
        <p key={i} className="my-2">
          {renderInline(line)}
        </p>,
      );
    }
    i++;
  }

  return <div className="h-full overflow-y-auto p-5 text-[15px] leading-relaxed text-zinc-200 select-text"><div className="mx-auto max-w-[68ch]">{blocks}</div></div>;
};

export const NotesStudioApp: React.FC = () => {
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [activeNote, setActiveNote] = useState<NoteEntry | null>(null);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [view, setView] = useState<"split" | "edit" | "preview">("split");
  const [filter, setFilter] = useState("");
  /** On a narrow screen, the list and the note take turns. */
  const [reading, setReading] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const phone = useIsMobile();
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const session = React.useContext(WindowSessionContext);
  const revision = useSurfaceRevision(
    phone && !reading,
    activeNote?.path,
    content,
    savedContent,
    saving,
  );
  useAppSurface({
    dock: {
      label: "Ouvrir " + (activeNote?.name ?? "Notes"),
      value: content !== savedContent ? "Modifié" : "Enregistré",
      detail: activeNote?.name,
    },
    document: activeNote?.path,
    title: phone && !reading ? undefined : activeNote?.name.replace(/\.md$/, ""),
    revision,
    status: "live",
    state: {
      document: activeNote?.path,
      content,
      dirty: content !== savedContent,
      saving,
    },
    actions: {
      save: {
        label: "Enregistrer cette note",
        run: async () => {
          if (!(await saveNote()))
            throw new Error("Échec de sauvegarde de la note");
          return { document: activeNote?.path };
        },
      },
    },
  });

  const loadNotes = useCallback(async () => {
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.gen(function* () {
          const fs = yield* GuestFsService;
          yield* fs.mkdir(NOTES_DIR);
          let entries = yield* fs.listDir(NOTES_DIR);
          const mdFiles = entries.filter(
            (e) => !e.isDir && e.name.endsWith(".md"),
          );
          if (mdFiles.length === 0) {
            yield* fs.writeFileText(`${NOTES_DIR}/Bienvenue.md`, WELCOME_NOTE);
            entries = yield* fs.listDir(NOTES_DIR);
          }
          return entries
            .filter((e) => !e.isDir && e.name.endsWith(".md"))
            .map((e) => ({ name: e.name, path: e.path, mtime: e.mtime }));
        }),
      ),
    );
    if (res._tag === "Right") {
      setNotes(res.right);
      if (!activeNote && res.right[0]) {
        void openNote(
          res.right.find((n) => n.path === session?.props?.documentPath) ??
            res.right[0],
        );
      }
    }
  }, [activeNote]);

  const openNote = async (n: NoteEntry) => {
    await flush();
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GuestFsService, (fs) => fs.readFileText(n.path)),
      ),
    );
    if (res._tag === "Right") {
      if (session)
        wmStore.updateWindowProps(session.id, { documentPath: n.path });
      setActiveNote(n);
      setContent(res.right);
      setSavedContent(res.right);
    }
  };

  useEffect(() => {
    void loadNotes();
  }, []);

  const write = (path: string, text: string) =>
    appRuntime.runPromise(
      Effect.either(
        Effect.gen(function* () {
          yield* (yield* GuestFsService).writeFileText(path, text);
          yield* (yield* VmService).syncDisk();
        }),
      ),
    );

  const saveNote = async () => {
    if (!activeNote) return;
    setSaving(true);
    const res = await write(activeNote.path, content);
    setSaving(false);
    failed.current = res._tag === "Left" ? content : null;
    if (res._tag === "Right") setSavedContent(content);
    else wmStore.pushToast("Note non enregistrée", res.left.message, "error");
    return res._tag === "Right";
  };

  // Notes save themselves: shortly after typing stops, before another note opens, and when the window closes.
  const failed = useRef<string | null>(null);
  const pending = useRef<{ path: string; text: string } | null>(null);
  pending.current = activeNote && content !== savedContent ? { path: activeNote.path, text: content } : null;
  const flush = async () => {
    const p = pending.current;
    if (p) await write(p.path, p.text);
  };
  useEffect(() => {
    if (!activeNote || content === savedContent || saving || failed.current === content) return;
    const id = setTimeout(() => void saveNote(), 1200);
    return () => clearTimeout(id);
  }, [content, savedContent, activeNote, saving]);
  useEffect(() => () => void flush(), []);

  const createNote = async () => {
    const raw = await askText({ title: "Nouvelle note", action: "Créer", value: `Note du ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` });
    if (!raw) return;
    const title = raw.replace(/\.md$/, "").replace(/\//g, "-");
    const name = `${title}.md`;
    const path = `${NOTES_DIR}/${name}`;
    const same = notes.find((n) => n.path === path);
    if (!same) {
      const res = await write(path, `# ${title}\n\n`);
      if (res._tag === "Left") {
        wmStore.pushToast("Note non créée", res.left.message, "error");
        return;
      }
      await loadNotes();
    }
    await openNote(same ?? { name, path, mtime: "" });
    setReading(true);
  };

  const renameNote = async (n: NoteEntry) => {
    const old = n.name.replace(/\.md$/, "");
    const raw = await askText({ title: "Renommer la note", action: "Renommer", value: old });
    const name = `${raw?.replace(/\.md$/, "").replace(/\//g, "-")}.md`;
    if (!raw || name === n.name) return;
    if (notes.some((x) => x.name === name)) {
      wmStore.pushToast("Ce nom est déjà pris", name.replace(/\.md$/, ""), "error");
      return;
    }
    await flush();
    setSavedContent(content);
    const path = `${NOTES_DIR}/${name}`;
    const res = await appRuntime.runPromise(Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.rename(n.path, path))));
    if (res._tag === "Left") {
      wmStore.pushToast("Note non renommée", res.left.message, "error");
      return;
    }
    pending.current = null;
    await loadNotes();
    await openNote({ name, path, mtime: n.mtime });
  };

  const deleteNote = async (n: NoteEntry) => {
    if (!(await askConfirm({ title: `Supprimer « ${n.name.replace(/\.md$/, "")} » ?`, text: "Cette note sera effacée définitivement.", action: "Supprimer", danger: true }))) return;
    pending.current = null;
    const res = await appRuntime.runPromise(
      Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.remove(n.path))),
    );
    if (res._tag === "Left") {
      wmStore.pushToast("Note non supprimée", res.left.message, "error");
      return;
    }
    if (activeNote?.path === n.path) {
      setActiveNote(null);
      setContent("");
      setSavedContent("");
      setReading(false);
    }
    await loadNotes();
  };

  const insertSnippet = (before: string, after = "") => {
    const ta = editorRef.current;
    if (!ta) return;
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    const selected = content.slice(s, e);
    const next =
      content.slice(0, s) + before + selected + after + content.slice(e);
    setContent(next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.selectionStart = s + before.length;
      ta.selectionEnd = s + before.length + selected.length;
    });
  };

  const toggleCheckboxLine = (lineIdx: number) => {
    const lines = content.split("\n");
    const l = lines[lineIdx];
    if (!l) return;
    lines[lineIdx] = /^[-*]\s+\[[xX]\]/.test(l)
      ? l.replace(/\[[xX]\]/, "[ ]")
      : l.replace(/\[ \]/, "[x]");
    setContent(lines.join("\n"));
  };

  const downloadNote = () => {
    if (!activeNote) return;
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeNote.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredNotes = notes.filter((n) =>
    n.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const dirty = content !== savedContent;

  const formats = [
    ["Titre", Heading, "## ", ""],
    ["Gras", Bold, "**", "**"],
    ["Italique", Italic, "*", "*"],
    ["Liste", List, "- ", ""],
    ["Case à cocher", CheckSquare, "- [ ] ", ""],
    ["Citation", Quote, "> ", ""],
    ["Code", Code, "```\n", "\n```"],
  ] as const;

  return (
    <div data-horizon-app="notes" className="@container h-full w-full hz-app text-zinc-200">
      <div className="flex h-full">
        <aside className={`${reading ? "hidden" : "flex"} w-full shrink-0 flex-col gap-2 p-3 @2xl:flex @2xl:w-60 @2xl:border-r @2xl:border-white/10`}>
          <div className="flex items-center gap-1">
            <input
              type="search"
              aria-label="Chercher une note"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Chercher"
              className="h-9 min-w-0 flex-1 rounded-lg border border-white/15 bg-(--hz-app-well) px-3 text-[13px] outline-none placeholder:text-zinc-400 focus:border-(--hz-accent) pointer-coarse:h-11 pointer-coarse:text-base"
            />
            <Tool label="Nouvelle note" press={() => void createNote()}><FilePlus2 /></Tool>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {filteredNotes.map((n) => (
              <button
                key={n.path}
                type="button"
                aria-current={activeNote?.path === n.path || undefined}
                onClick={() => { void openNote(n); setReading(true); }}
                className="flex min-h-10 w-full items-center rounded-lg px-3 text-left text-[13px] hover:bg-white/6 @2xl:aria-[current]:bg-white/12 pointer-coarse:min-h-13 pointer-coarse:text-base"
              >
                <span className="truncate">{n.name.replace(/\.md$/, "")}</span>
              </button>
            ))}
            {filteredNotes.length === 0 && filter && <p className="px-3 py-2 text-[13px] text-zinc-400">Aucune note à ce nom.</p>}
          </div>
        </aside>

        {activeNote ? (
          <div className={`${reading ? "flex" : "hidden"} min-w-0 flex-1 flex-col @2xl:flex`}>
            <div className="flex shrink-0 items-center gap-1 border-b border-white/10 px-2 py-1">
              <span className="@2xl:hidden"><Tool label="Toutes les notes" press={() => { void flush(); setReading(false); }}><ArrowLeft /></Tool></span>
              <span className="min-w-0 truncate px-1.5 text-sm font-medium">{activeNote.name.replace(/\.md$/, "")}</span>
              <span className="text-xs text-zinc-400" role="status">{saving ? "Enregistrement…" : dirty ? "Modifiée" : "Enregistrée"}</span>
              <span className="flex-1" />
              <Tool label={view === "preview" ? "Modifier" : "Lire"} press={() => setView(view === "preview" ? "split" : "preview")}>{view === "preview" ? <PencilLine /> : <Eye />}</Tool>
              {view !== "preview" && (
                <span className="hidden @4xl:block"><Tool label="Aperçu à côté" on={view === "split"} press={() => setView(view === "split" ? "edit" : "split")}><Columns2 /></Tool></span>
              )}
              <Tool label="Plus d’actions" press={(e) => setMenu(below(e))}><MoreHorizontal /></Tool>
            </div>
            <div className="flex min-h-0 flex-1 divide-x divide-white/10">
              {view !== "preview" && (
                <div className="flex min-w-0 flex-1 flex-col">
                  <textarea
                    ref={editorRef}
                    aria-label="Texte de la note"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                        e.preventDefault();
                        void saveNote();
                      }
                    }}
                    placeholder="Écrivez votre note…"
                    className="min-h-0 w-full flex-1 resize-none bg-transparent p-5 text-[15px] leading-relaxed outline-none select-text pointer-coarse:text-base"
                  />
                  <div role="toolbar" aria-label="Mise en forme" className="flex shrink-0 overflow-x-auto border-t border-white/10 px-2 py-1">
                    {formats.map(([label, Icon, before, after]) => (
                      <Tool key={label} label={label} press={() => insertSnippet(before, after)}><Icon /></Tool>
                    ))}
                  </div>
                </div>
              )}
              {view !== "edit" && (
                <div className={`min-w-0 flex-1 ${view === "split" ? "hidden @4xl:block" : ""}`}>
                  <MarkdownPreview content={content} onToggleCheckbox={toggleCheckboxLine} />
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="hidden flex-1 items-center justify-center @2xl:flex">
            <button type="button" onClick={() => void createNote()} className="hz-btn hz-btn-primary">Nouvelle note</button>
          </div>
        )}
      </div>
      {menu && activeNote && (
        <ActionMenu
          label={activeNote.name.replace(/\.md$/, "")}
          at={menu}
          close={() => setMenu(null)}
          actions={[
            { label: "Renommer", icon: PencilLine, run: () => void renameNote(activeNote) },
            { label: "Télécharger", icon: Download, run: downloadNote },
            { label: "Supprimer", icon: Trash2, danger: true, run: () => void deleteNote(activeNote) },
          ]}
        />
      )}
    </div>
  );
};
