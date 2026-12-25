import { Search, X } from "lucide-react";
import React, { useRef, useState } from "react";
import { useDynamicApps } from "../core/dynamic-apps-store.ts";
import { useWm, wmStore } from "../wm/wm-store.ts";
import { APP_GROUPS, AppIcon, appMeta, launchableApps, matchScore, type AppGroup } from "./horizon/app-meta.tsx";
import { usePanelFocus } from "./horizon/use-panel-focus.ts";

interface Entry {
  readonly key: string;
  readonly name: string;
  readonly about: string;
  readonly group: AppGroup | "mine";
  readonly words: string;
  readonly icon: React.ReactNode;
  readonly open: () => void;
}

const close = (): void => wmStore.setLauncher(false);

const Launcher: React.FC = () => {
  const mine = useDynamicApps();
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(true, panel, close);

  const all: readonly Entry[] = [
    ...mine.map((a): Entry => ({
      key: "mine-" + a.id,
      name: a.shortTitle,
      about: a.description,
      group: "mine",
      words: a.title + " " + a.id,
      icon: (
        <span className="hz-app-icon" data-hue="sand" style={{ width: 48, height: 48, borderRadius: 13, fontSize: 20, fontWeight: 600 }}>
          {a.shortTitle.slice(0, 1).toUpperCase()}
        </span>
      ),
      open: () => wmStore.openDynamicApp(a),
    })),
    ...launchableApps().map((id): Entry => {
      const m = appMeta(id);
      return { key: id, name: m.name, about: m.about, group: m.group, words: `${m.words ?? ""} ${m.about} ${id}`, icon: <AppIcon id={id} size={48} />, open: () => wmStore.openApp(id) };
    }),
  ];
  const launch = (e: Entry): void => {
    close();
    e.open();
  };
  const searching = query.trim() !== "";
  const found = all
    .map((e) => ({ e, score: matchScore(query, e.name, e.words) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => (searching ? b.score - a.score : 0))
    .map((x) => x.e);

  const grid = (list: readonly Entry[], icons: boolean) => (
    <div className="hz-app-grid" data-icons={icons || undefined}>
      {list.map((e) => (
        <button key={e.key} type="button" onClick={() => launch(e)}>
          {e.icon}
          <span>
            <strong>{e.name}</strong>
            <small>{e.about}</small>
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      <div className="hz-scrim" onClick={close} />
      <div ref={panel} className="hz-surface hz-launcher" role="dialog" aria-modal="true" aria-label="Applications">
        <div className="hz-field">
          <Search size={19} />
          <input
            // A phone would open its keyboard over the icons.
            data-autofocus={matchMedia("(pointer: fine)").matches || undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && found[0]) launch(found[0]);
            }}
            placeholder="Chercher une application"
            aria-label="Chercher une application"
            enterKeyHint="go"
          />
          <button type="button" className="hz-icon-btn" aria-label="Fermer" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div className="hz-launcher-list">
          {searching
            ? found.length > 0
              ? grid(found, false)
              : <p className="hz-empty">Aucune application ne correspond à « {query.trim()} ».</p>
            : [{ id: "mine" as const, label: "Mes apps" }, ...APP_GROUPS].map((g) => {
                const list = found.filter((e) => e.group === g.id);
                return list.length > 0 && (
                  <section key={g.id} aria-label={g.label}>
                    <h3>{g.label}</h3>
                    {grid(list, true)}
                  </section>
                );
              })}
        </div>
      </div>
    </>
  );
};

export const AppLauncherOverlay: React.FC = () => (useWm().launcherOpen ? <Launcher /> : null);
