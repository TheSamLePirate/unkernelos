import { X, type LucideIcon } from "lucide-react";
import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePanelFocus } from "./use-panel-focus.ts";

export interface MenuAction {
  readonly label: string;
  readonly icon: LucideIcon;
  readonly run: () => void;
  readonly keys?: string;
  /** Present: the entry is a choice, and this says whether it is the current one. */
  readonly on?: boolean;
  readonly danger?: boolean;
}

/** A menu at a point on a computer, a sheet under the thumb on a phone. */
export const ActionMenu: React.FC<{
  readonly label: string;
  readonly at: { readonly x: number; readonly y: number };
  readonly actions: readonly (MenuAction | false | null | undefined | "")[];
  readonly close: () => void;
}> = ({ label, at, actions, close }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  usePanelFocus(true, ref, close);
  useLayoutEffect(() => {
    const el = ref.current!;
    setPos({
      left: Math.max(8, Math.min(at.x, innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(at.y, innerHeight - el.offsetHeight - 8)),
    });
  }, [at.x, at.y]);

  return createPortal(
    <>
      <div className="hz-scrim hz-menu-scrim" onClick={close} onContextMenu={(e) => { e.preventDefault(); close(); }} />
      <div
        ref={ref}
        role="menu"
        aria-label={label}
        className="hz-surface hz-menu"
        style={pos}
        onKeyDown={(e) => {
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const all = [...ref.current!.querySelectorAll<HTMLElement>("[data-entry]")];
          all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
        }}
      >
        <div className="hz-menu-head">
          <h2>{label}</h2>
          <button type="button" className="hz-icon-btn" aria-label="Fermer" onClick={close}><X size={20} /></button>
        </div>
        {actions.map((a) => a && (
          <button
            key={a.label}
            type="button"
            data-entry
            data-autofocus
            role={a.on === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={a.on}
            className="hz-row"
            data-danger={a.danger || undefined}
            onClick={() => { close(); a.run(); }}
          >
            <a.icon />
            <span><strong>{a.label}</strong></span>
            {a.keys && <kbd>{a.keys}</kbd>}
          </button>
        ))}
      </div>
    </>,
    document.body,
  );
};

/** Where a menu opened by this button goes: right below it. */
export const below = (e: React.MouseEvent<HTMLElement>): { x: number; y: number } => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.right - 256, y: r.bottom + 6 };
};
