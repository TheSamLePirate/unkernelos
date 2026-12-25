import { ClipboardList, Pin, Search, Trash2, X } from "lucide-react";
import React, { useRef, useState } from "react";
import { clipboardStore, useClipboardHistory } from "../core/clipboard-store.ts";
import { useWm, wmStore } from "../wm/wm-store.ts";
import { usePanelFocus } from "./horizon/use-panel-focus.ts";

const close = () => wmStore.setClipboardOpen(false);

/** What was copied, here or in Linux (pbcopy, osctl), to copy it again. */
const ClipboardPanel: React.FC = () => {
  const entries = useClipboardHistory();
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(true, panel, close);
  const q = query.trim().toLowerCase();
  const shown = entries.filter((e) => !q || e.text.toLowerCase().includes(q));

  const copy = async (text: string) => {
    await clipboardStore.copyToHost(text, "manual");
    close();
    wmStore.pushToast("Copié", text.trim().slice(0, 80), "success");
  };

  return (
    <>
      <div className="hz-scrim" style={{ zIndex: 100 }} onClick={close} />
      <div ref={panel} className="hz-surface hz-palette" role="dialog" aria-modal="true" aria-label="Copiés récemment">
        <div className="hz-field">
          <Search size={19} />
          <input data-autofocus aria-label="Chercher dans les textes copiés" placeholder="Chercher un texte copié" autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="button" className="hz-icon-btn" aria-label="Fermer" onClick={close}><X size={20} /></button>
        </div>
        <div className="hz-results">
          {shown.length === 0 && (
            <p className="hz-clip-empty"><ClipboardList size={20} />{q ? "Aucun texte ne correspond." : "Rien pour l’instant. Ce que vous copiez apparaît ici."}</p>
          )}
          {shown.map((e) => (
            <div key={e.id} className="hz-clip">
              <button type="button" className="hz-row" onClick={() => void copy(e.text)} title="Copier">
                <span>
                  <strong>{e.text.trim().slice(0, 300)}</strong>
                  <small>{new Date(e.timestamp).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</small>
                </span>
              </button>
              <button type="button" className="hz-icon-btn" aria-pressed={e.pinned} aria-label={e.pinned ? "Ne plus garder" : "Garder ce texte"} title={e.pinned ? "Ne plus garder" : "Garder"} onClick={() => clipboardStore.togglePin(e.id)}><Pin size={16} /></button>
              <button type="button" className="hz-icon-btn" aria-label="Effacer ce texte" title="Effacer" onClick={() => clipboardStore.remove(e.id)}><Trash2 size={16} /></button>
            </div>
          ))}
          {entries.some((e) => !e.pinned) && (
            <button type="button" className="hz-row" data-danger onClick={() => clipboardStore.clearUnpinned()}>
              <Trash2 /><span><strong>Tout effacer, sauf les textes gardés</strong></span>
            </button>
          )}
        </div>
      </div>
    </>
  );
};

export const ClipboardOverlay: React.FC = () => (useWm().clipboardOpen ? <ClipboardPanel /> : null);
