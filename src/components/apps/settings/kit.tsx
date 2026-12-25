/** Small pieces shared by the Store, Settings and the machine's windows. */
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Info, Loader2, OctagonAlert, Search, type LucideIcon } from "lucide-react";
import React, { useEffect, useId, useRef, useState } from "react";
import "./kit.css";
export { formatBytes, formatMiB, maskSecret } from "./format.ts";
import { maskSecret } from "./format.ts";

export type ButtonKind = "plain" | "primary" | "danger" | "quiet";

export const Button: React.FC<
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type"> & { kind?: ButtonKind; icon?: LucideIcon; busy?: boolean }
> = ({ kind = "plain", icon: Icon, busy, children, disabled, className = "", ...rest }) => (
  <button
    type="button"
    className={`uk-btn ${className}`}
    data-kind={kind}
    data-icon-only={children === undefined ? "" : undefined}
    disabled={disabled || busy}
    aria-busy={busy || undefined}
    {...rest}
  >
    {busy ? <Loader2 className="uk-spin" aria-hidden /> : Icon ? <Icon aria-hidden /> : null}
    {children}
  </button>
);

export const Section: React.FC<{ title: string; intro?: React.ReactNode; id?: string; children: React.ReactNode }> = ({ title, intro, id, children }) => (
  <section className="uk-section" id={id} data-setting-section={title}>
    <header>
      <h2>{title}</h2>
      {intro ? <p>{intro}</p> : null}
    </header>
    {children}
  </section>
);

/** One setting: what it is, a sentence, its control. `wide` goes under the text in a narrow window, `stack` always. */
export const Row: React.FC<{
  label: React.ReactNode;
  hint?: React.ReactNode;
  htmlFor?: string;
  wide?: boolean;
  stack?: boolean;
  children?: React.ReactNode;
}> = ({ label, hint, htmlFor, wide, stack, children }) => (
  <div className="uk-row" data-wide={wide ? "" : undefined} data-stack={stack ? "" : undefined}>
    <div className="uk-row-text">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <strong>{label}</strong>}
      {hint ? <p>{hint}</p> : null}
    </div>
    {children !== undefined ? <div className="uk-row-control">{children}</div> : null}
  </div>
);

export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; id?: string }> = ({
  checked,
  onChange,
  label,
  disabled,
  id,
}) => (
  <button type="button" id={id} role="switch" className="uk-switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />
);

export const ToggleRow: React.FC<{ label: string; hint?: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }> = ({
  label,
  hint,
  checked,
  onChange,
  disabled,
}) => (
  <Row label={label} hint={hint}>
    <Switch label={label} checked={checked} onChange={onChange} disabled={disabled} />
  </Row>
);

export const SelectRow = <T extends string | number>({
  label,
  hint,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  hint?: React.ReactNode;
  value: T;
  options: readonly { readonly value: T; readonly label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) => {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id} wide>
      <select
        id={id}
        className="uk-field"
        value={String(value)}
        disabled={disabled}
        onChange={(e) => {
          const next = options.find((o) => String(o.value) === e.target.value);
          if (next) onChange(next.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </Row>
  );
};

export const SliderRow: React.FC<{
  label: string;
  hint?: React.ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  disabled?: boolean;
}> = ({ label, hint, value, min, max, step = 1, format = String, onChange, disabled }) => {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id} wide>
      <input
        id={id}
        type="range"
        className="uk-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="uk-value">{format(value)}</span>
    </Row>
  );
};

/** A text setting, saved when the field is left or Enter is pressed. */
export const TextRow: React.FC<{
  label: string;
  hint?: React.ReactNode;
  value: string;
  placeholder?: string;
  mono?: boolean;
  type?: string;
  onSave: (v: string) => void;
  children?: React.ReactNode;
}> = ({ label, hint, value, placeholder, mono, type = "text", onSave, children }) => {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    if (draft.trim() !== value) onSave(draft.trim());
  };
  return (
    <Row label={label} hint={hint} htmlFor={id} wide>
      <input
        id={id}
        type={type}
        className={`uk-field ${mono ? "uk-mono" : ""}`}
        value={draft}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
        }}
      />
      {children}
    </Row>
  );
};

export const Segmented = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { readonly value: T; readonly label: string }[];
  onChange: (v: T) => void;
}) => (
  <div className="uk-seg" role="group" aria-label={label}>
    {options.map((o) => (
      <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
        {o.label}
      </button>
    ))}
  </div>
);

const TONE_ICON = { info: Info, warn: AlertTriangle, danger: OctagonAlert, ok: CheckCircle2 } as const;
export const Note: React.FC<{ tone?: keyof typeof TONE_ICON; children: React.ReactNode }> = ({ tone = "info", children }) => {
  const Icon = TONE_ICON[tone];
  return (
    <div className="uk-note" data-tone={tone} role={tone === "danger" ? "alert" : undefined}>
      <Icon aria-hidden />
      <div>{children}</div>
    </div>
  );
};

export const Progress: React.FC<{ percent: number; label: string }> = ({ percent, label }) => (
  <div className="uk-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
    <span style={{ width: `${Math.max(1, Math.min(100, percent))}%` }} />
  </div>
);

export const SearchField: React.FC<{ value: string; onChange: (v: string) => void; label: string }> = ({ value, onChange, label }) => (
  <div className="uk-search">
    <Search aria-hidden />
    <input type="search" className="uk-field" value={value} placeholder={label} aria-label={label} onChange={(e) => onChange(e.target.value)} />
  </div>
);

/** A button that asks again in its place: no browser dialog. */
export const ConfirmButton: React.FC<{
  children: React.ReactNode;
  question: React.ReactNode;
  confirm: string;
  onConfirm: () => void | Promise<void>;
  icon?: LucideIcon;
  kind?: ButtonKind;
  disabled?: boolean;
}> = ({ children, question, confirm, onConfirm, icon, kind = "plain", disabled }) => {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) cancelRef.current?.focus();
  }, [asking]);
  if (!asking)
    return (
      <Button kind={kind} icon={icon} disabled={disabled} onClick={() => setAsking(true)}>
        {children}
      </Button>
    );
  return (
    <div
      className="uk-note"
      data-tone="warn"
      role="alertdialog"
      aria-label={confirm}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) {
          e.stopPropagation();
          setAsking(false);
        }
      }}
    >
      <AlertTriangle aria-hidden />
      <div>
        {question}
        <div className="uk-actions">
          <button ref={cancelRef} type="button" className="uk-btn" disabled={busy} onClick={() => setAsking(false)}>
            Annuler
          </button>
          <Button
            kind="danger"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
                setAsking(false);
              }
            }}
          >
            {confirm}
          </Button>
        </div>
      </div>
    </div>
  );
};

/** The end of a secret, to recognise it by. Short ones show nothing. */

/**
 * A secret: typed once, then only its last characters are shown. What is saved
 * never comes back to the field.
 */
export const SecretRow: React.FC<{
  label: string;
  hint?: React.ReactNode;
  value: string;
  placeholder?: string;
  /** Why the typed value looks wrong, or null. */
  check?: (v: string) => string | null;
  onSave: (v: string) => void;
}> = ({ label, hint, value, placeholder, check, onSave }) => {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [shown, setShown] = useState(false);
  const warning = draft.trim() && check ? check(draft.trim()) : null;
  const close = () => {
    setEditing(false);
    setDraft("");
    setShown(false);
  };
  if (value && !editing)
    return (
      <Row label={label} hint={hint}>
        <span className="uk-mono uk-muted">{maskSecret(value)}</span>
        <Button onClick={() => setEditing(true)}>Remplacer</Button>
        <Button kind="quiet" onClick={() => onSave("")}>
          Retirer
        </Button>
      </Row>
    );
  return (
    <Row label={label} hint={warning ? <span className="uk-warn">{warning}</span> : hint} htmlFor={id} wide>
      <input
        id={id}
        className="uk-field uk-mono"
        type={shown ? "text" : "password"}
        value={draft}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore
        data-lpignore="true"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft.trim()) {
            onSave(draft.trim());
            close();
          }
        }}
      />
      {draft ? <Button kind="quiet" icon={shown ? EyeOff : Eye} aria-label={shown ? "Masquer la saisie" : "Montrer la saisie"} onClick={() => setShown(!shown)} /> : null}
      <Button
        kind={draft.trim() ? "primary" : "plain"}
        disabled={!draft.trim()}
        onClick={() => {
          onSave(draft.trim());
          close();
        }}
      >
        Enregistrer
      </Button>
      {editing ? (
        <Button kind="quiet" onClick={close}>
          Annuler
        </Button>
      ) : null}
    </Row>
  );
};
