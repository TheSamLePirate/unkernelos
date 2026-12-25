/** A list of things to switch on or off, and the one being looked at. */
import { Plus } from "lucide-react";
import React, { useState } from "react";
import { Switch } from "../settings/kit.tsx";
import { Back, Empty } from "./tool.tsx";

export function MasterDetail<T extends { readonly id: string }>({ label, items, id, onPick, name, about, isOn, onToggle, before, add, empty, children }: {
  label: string;
  items: readonly T[];
  id: string;
  onPick: (id: string) => void;
  name: (item: T) => string;
  about: (item: T) => React.ReactNode;
  isOn?: (item: T) => boolean;
  onToggle?: (item: T, on: boolean) => void;
  before?: React.ReactNode;
  /** Adds one and gives its id. */
  add?: { readonly label: string; readonly run: () => string };
  empty: string;
  children: (item: T, back: React.ReactNode) => React.ReactNode;
}) {
  const [pane, setPane] = useState<"list" | "detail">("list");
  const item = items.find((i) => i.id === id) ?? items[0];
  return (
    <div className="tl-panes" data-pane={pane}>
      <section className="tl-pane" aria-label={label}>
        {add && (
          <div className="tl-bar">
            <button type="button" className="hz-btn w-full" onClick={() => { onPick(add.run()); setPane("detail"); }}>
              <Plus size={15} aria-hidden />{add.label}
            </button>
          </div>
        )}
        <div className="tl-scroll">
          {before}
          <ul className="tl-list">
            {items.map((i) => (
              <li key={i.id} className="pr-3">
                <button type="button" className="tl-item" aria-current={i === item} onClick={() => { onPick(i.id); setPane("detail"); }}>
                  <strong>{name(i)}</strong>
                  <span>{about(i)}</span>
                </button>
                {isOn && <Switch label={name(i)} checked={isOn(i)} onChange={(v) => onToggle?.(i, v)} />}
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="tl-pane" aria-label={item ? name(item) : "Détail"}>
        {item ? children(item, <Back label={label} onClick={() => setPane("list")} />) : <Empty title={empty} />}
      </section>
    </div>
  );
}

export const Slider: React.FC<{ label: string; value: number; min: number; max: number; step?: number; text: string; onChange: (v: number) => void }> = ({ label, value, min, max, step = 1, text, onChange }) => (
  <label className="tl-label">
    <span className="tl-between">{label}<span className="tl-num">{text}</span></span>
    <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);
