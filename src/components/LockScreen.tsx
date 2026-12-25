import React, { useEffect } from "react";
import { useWm, wmStore } from "../wm/wm-store.ts";
import { HorizonLandscape, useNow } from "./horizon/HorizonLandscape.tsx";

const unlock = (): void => wmStore.setLocked(false);

const Cover: React.FC = () => {
  const now = useNow(1000);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "Escape") return;
      e.preventDefault();
      unlock();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="hz-cover hz-lock" role="dialog" aria-modal="true" aria-label="Écran verrouillé" onClick={unlock}>
      <HorizonLandscape />
      <div className="hz-lock-body">
        <time>{now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</time>
        <p>{now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</p>
        <button type="button" autoFocus className="hz-btn hz-btn-primary" onClick={unlock}>
          Revenir au bureau
        </button>
      </div>
    </div>
  );
};

/** Hides the screen. It is a curtain, not a password: nothing here claims otherwise. */
export const LockScreen: React.FC = () => (useWm().locked ? <Cover /> : null);
