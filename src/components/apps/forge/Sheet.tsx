import { X } from "lucide-react";
import React, { useEffect, useId, useRef } from "react";

/** A dialog inside the app's window: the rest of the app waits, the rest of the desktop does not. */
export const Sheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const back = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const id = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const others = [...back.current!.parentElement!.children].filter((c) => c !== back.current && !(c as HTMLElement).inert) as HTMLElement[];
    for (const el of others) el.inert = true;
    box.current!.focus();
    // On the document: when a step replaces another, the focused button is gone and keys go to the body.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const at = document.activeElement;
      if (at === document.body || back.current?.contains(at)) close.current();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      for (const el of others) el.inert = false;
      before?.focus();
    };
  }, []);
  return (
    <div className="fg-sheet-back" ref={back} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="fg-sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={box}>
        <header>
          <h2 id={id}>{title}</h2>
          <button className="hz-icon-btn" onClick={onClose} aria-label="Fermer"><X size={17} /></button>
        </header>
        {children}
      </div>
    </div>
  );
};
