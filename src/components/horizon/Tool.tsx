import React from "react";

/** An icon button in an app's toolbar: 32px with a mouse, 44px under a finger. */
export const Tool: React.FC<{
  label: string;
  /** Shown after the label in the tooltip: a shortcut or a detail. */
  hint?: string;
  on?: boolean;
  off?: boolean;
  press: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactElement<{ size?: number }>;
}> = ({ label, hint, on, off, press, children }) => (
  <button
    type="button"
    aria-label={label}
    title={hint ? `${label} (${hint})` : label}
    aria-pressed={on}
    disabled={off}
    onClick={press}
    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/10 disabled:opacity-35 pointer-coarse:h-11 pointer-coarse:w-11 ${
      on ? "text-(--hz-accent)" : "text-zinc-300"
    }`}
  >
    {React.cloneElement(children, { size: 18 })}
  </button>
);
