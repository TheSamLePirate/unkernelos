import { Pencil, Plus } from "lucide-react";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { errorText, IconButton, Note } from "../shared/tool.tsx";
import { parseGlossary, type GlossaryEntry } from "../../../core/poule-story.ts";
import { glossaryEntry, glossarySignature, removeGlossaryEntry, writeGlossaryEntry } from "../../../core/poule-glossary.ts";

type Draft = { original: GlossaryEntry | null; signature: string; usual: string; rigorous: string };

export function GlossaryEditor({ source, usedKeys, onChange }: {
  source: string;
  usedKeys: readonly string[];
  onChange: (source: string) => void;
}) {
  const id = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const entries = useMemo(() => [...parseGlossary(source).values()], [source]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<{ entry: GlossaryEntry; after: string } | null>(null);
  useEffect(() => {
    if (removed && source !== removed.after) setRemoved(null);
  }, [source]);
  const edit = (entry: GlossaryEntry | null, button: HTMLButtonElement) => {
    trigger.current = button;
    setError("");
    setDraft({ original: entry, signature: entry ? glossarySignature(entry) : "", usual: entry?.usual ?? "", rigorous: entry?.rigorous ?? "" });
  };
  const close = () => {
    setDraft(null);
    setError("");
    requestAnimationFrame(() => {
      const button = trigger.current?.isConnected ? trigger.current : addButton.current;
      button?.focus({ preventScroll: true });
    });
  };
  const checkConflict = () => {
    if (draft?.original && JSON.stringify(parseGlossary(source).get(draft.original.key)) !== JSON.stringify(draft.original))
      throw new Error("Cette définition a changé dans le code. Annulez puis rouvrez-la pour modifier sa version actuelle.");
  };
  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    try {
      checkConflict();
      const entry = glossaryEntry(draft.signature, draft.usual, draft.rigorous);
      onChange(writeGlossaryEntry(source, entry, draft.original?.key));
      close();
    } catch (e) { setError(errorText(e)); }
  };
  const remove = () => {
    if (!draft?.original) return;
    try {
      checkConflict();
      const after = removeGlossaryEntry(source, draft.original.key);
      setRemoved({ entry: draft.original, after });
      onChange(after);
      close();
    } catch (e) { setError(errorText(e)); }
  };

  return (
    <section data-proof-glossary aria-label="Vocabulaire du récit" className="tl-section border-t border-(--hz-line) pt-5">
      <div className="tl-between">
        <h3>Vocabulaire du récit</h3>
        <button ref={addButton} type="button" className="hz-btn" onClick={(e) => edit(null, e.currentTarget)} disabled={!!draft}><Plus size={15} />Ajouter une définition</button>
      </div>
      <p className="tl-small">Vos mots pour les symboles de la preuve. Ils sont gardés dans les commentaires du fichier et ne changent pas les formules vérifiées.</p>
      {entries.length > 0 && (
        <ul className="tl-list tl-lines">
          {entries.map((entry) => (
            <li key={entry.key} className="!items-start !gap-3 py-2">
              <code className="w-24 shrink-0 pt-1 text-(--hz-accent)">{glossarySignature(entry)}</code>
              <div className="tl-grow [overflow-wrap:anywhere]">
                <p>{entry.usual}</p>
                {entry.rigorous && <p className="tl-small">{entry.rigorous}</p>}
                {!usedKeys.includes(entry.key) && <p className="tl-small">Pas encore utilisé dans ce récit.</p>}
              </div>
              <IconButton label={`Modifier la définition de ${entry.key}`} icon={Pencil} disabled={!!draft} onClick={(e) => edit(entry, e.currentTarget)} />
            </li>
          ))}
        </ul>
      )}
      {draft && (
        <form onSubmit={save} onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
        }} className="tl-form rounded-(--hz-r-m) bg-(--hz-raised) p-4" aria-label={draft.original ? "Modifier une définition" : "Nouvelle définition"}>
          <label htmlFor={id + "-symbol"} className="tl-label">
            Symbole et paramètres
            <input id={id + "-symbol"} className="tl-field tl-mono" aria-label="Symbole et paramètres" autoFocus autoComplete="off" spellCheck={false} value={draft.signature}
              onChange={(e) => setDraft({ ...draft, signature: e.target.value })} placeholder="pair(n)" />
          </label>
          <label htmlFor={id + "-usual"} className="tl-label">
            Lecture usuelle
            <textarea id={id + "-usual"} className="tl-field" aria-label="Lecture usuelle" rows={2} value={draft.usual} onChange={(e) => setDraft({ ...draft, usual: e.target.value })} placeholder="{n} est pair" />
          </label>
          <label htmlFor={id + "-rigorous"} className="tl-label">
            Définition rigoureuse, facultative
            <textarea id={id + "-rigorous"} className="tl-field" aria-label="Définition rigoureuse" rows={2} value={draft.rigorous} onChange={(e) => setDraft({ ...draft, rigorous: e.target.value })} placeholder="{n} est divisible par 2" />
          </label>
          <p className="tl-small">{"{n}"}, {"{x}"} ou {"{y}"} reprennent les paramètres. La définition rigoureuse apparaît à la première mention.</p>
          {error && <Note tone="bad">{error}</Note>}
          <div className="tl-actions">
            <button type="submit" className="hz-btn">Enregistrer</button>
            <button type="button" className="hz-btn" onClick={close}>Annuler</button>
            {draft.original && <button type="button" className="hz-btn ml-auto" data-danger onClick={remove}>Supprimer</button>}
          </div>
        </form>
      )}
      {removed && (
        <div role="status" className="tl-actions tl-muted">
          Définition de {removed.entry.key} supprimée.
          <button type="button" className="hz-btn" onClick={() => {
            if (source === removed.after) onChange(writeGlossaryEntry(source, removed.entry));
            setRemoved(null);
          }}>Rétablir</button>
        </div>
      )}
    </section>
  );
}
