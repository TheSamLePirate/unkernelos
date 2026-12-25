/** Small pieces shared by the tool apps; their look is in tool.css. */
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Copy, Info, type LucideIcon } from "lucide-react";
import React, { useEffect, useId, useRef, useState } from "react";
import "./tool.css";

export const IconButton: React.FC<
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { label: string; icon: LucideIcon; on?: boolean; spin?: boolean }
> = ({ label, icon: Icon, on, spin, className = "", ...rest }) => (
  <button type="button" aria-label={label} title={label} aria-pressed={on} className={`hz-icon-btn ${className}`} {...rest}>
    <Icon size={17} className={spin ? "tl-spin" : undefined} aria-hidden />
  </button>
);

/** In a narrow window, goes back to the list. */
export const Back: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <IconButton className="tl-back" label={label} icon={ArrowLeft} onClick={onClick} />
);

export interface TabDef<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly count?: number;
}
export const Tabs = <T extends string>({ label, tabs, value, onChange, className = "" }: {
  label: string;
  tabs: readonly TabDef<T>[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) => {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In a narrow window the bar scrolls: keep the current tab in sight, with a part of its neighbours.
    const el = bar.current!;
    const tab = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!tab) return;
    const left = tab.offsetLeft - el.offsetLeft;
    if (left - 40 < el.scrollLeft) el.scrollLeft = left - 40;
    else if (left + tab.offsetWidth + 40 > el.scrollLeft + el.clientWidth) el.scrollLeft = left + tab.offsetWidth + 40 - el.clientWidth;
  }, [value]);
  return (
  <div
    ref={bar}
    className={`tl-tabs ${className}`}
    role="tablist"
    aria-label={label}
    onKeyDown={(e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const i = (tabs.findIndex((t) => t.id === value) + step + tabs.length) % tabs.length;
      onChange(tabs[i]!.id);
      (e.currentTarget.children[i] as HTMLElement).focus();
    }}
  >
    {tabs.map((t) => (
      <button key={t.id} type="button" role="tab" aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)}>
        {t.label}
        {t.count ? <small>{t.count}</small> : null}
      </button>
    ))}
  </div>
  );
};

export const Segmented = <T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly { readonly value: T; readonly label: string }[];
  onChange: (v: T) => void;
}) => (
  <div className="tl-seg" role="group" aria-label={label}>
    {options.map((o) => (
      <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
    ))}
  </div>
);

/** At the bottom of a narrow window: which pane to see. */
export const PaneSwitch = <T extends string>({ value, options, onChange }: {
  value: T;
  options: readonly { readonly value: T; readonly label: string }[];
  onChange: (v: T) => void;
}) => (
  <nav className="tl-switch" aria-label="Vue">
    {options.map((o) => (
      <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
    ))}
  </nav>
);

export const Empty: React.FC<{ icon?: LucideIcon; title: string; children?: React.ReactNode; actions?: React.ReactNode }> = ({ icon: Icon, title, children, actions }) => (
  <div className="tl-empty">
    {Icon && <Icon size={26} strokeWidth={1.6} aria-hidden />}
    <h2>{title}</h2>
    {children && <p>{children}</p>}
    {actions && <div className="tl-actions">{actions}</div>}
  </div>
);

const TONES = { info: Info, warn: AlertTriangle, bad: AlertTriangle, ok: CheckCircle2 } as const;
export const Note: React.FC<{ tone?: keyof typeof TONES; children: React.ReactNode }> = ({ tone = "info", children }) => {
  const Icon = TONES[tone];
  return (
    <div className="tl-note" data-tone={tone} role={tone === "bad" ? "alert" : undefined}>
      <Icon size={16} aria-hidden />
      <div>{children}</div>
    </div>
  );
};

/** Copies, and says so for a moment. Without a label it is an icon. */
export const CopyButton: React.FC<{ text: string | (() => string); label?: string; title?: string }> = ({ text, label, title = "Copier" }) => {
  const [state, setState] = useState<"" | "done" | "failed">("");
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = () => {
    navigator.clipboard.writeText(typeof text === "function" ? text() : text).then(
      () => setState("done"),
      () => setState("failed"),
    );
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState(""), 1600);
  };
  const said = state === "done" ? "Copié" : state === "failed" ? "Copie refusée" : "";
  if (!label) return <IconButton label={said || title} icon={state === "done" ? Check : Copy} onClick={copy} />;
  return (
    <button type="button" className="hz-btn" title={title} onClick={copy}>
      {state === "done" ? <Check size={15} /> : <Copy size={15} />}
      <span aria-live="polite">{said || label}</span>
    </button>
  );
};

/** A button and the options it opens. The browser's popover closes it on Escape and outside clicks. */
export const Popover: React.FC<{ label: string; icon: LucideIcon; text?: string; children: React.ReactNode }> = ({ label, icon: Icon, text, children }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" popoverTarget={id} aria-expanded={open} aria-label={label} title={label} className={text ? "hz-btn" : "hz-icon-btn"}>
        <Icon size={text ? 15 : 17} aria-hidden />
        {text && <span className="tl-cut">{text}</span>}
      </button>
      <div
        id={id}
        popover="auto"
        role="dialog"
        aria-label={label}
        className="tl-pop"
        onToggle={(e) => {
          setOpen(e.newState === "open");
          if (e.newState !== "open") return;
          const pop = e.currentTarget;
          const r = pop.previousElementSibling!.getBoundingClientRect();
          pop.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - pop.offsetHeight - 8))}px`;
          pop.style.left = `${Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8))}px`;
        }}
      >
        {children}
      </div>
    </>
  );
};

/** ⌘/Ctrl+Enter runs. */
export const onRunKey = (run: () => void) => (e: React.KeyboardEvent) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
    e.preventDefault();
    run();
  }
};

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
export const clock = (at: number): string => new Date(at).toLocaleTimeString("fr", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
/** Paths as people know them. */
export const homePath = (p: string): string => p.replace(/^\/home\/user\b/, "~");
