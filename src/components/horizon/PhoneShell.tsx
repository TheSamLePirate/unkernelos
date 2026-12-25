import { Home, Layers, Plus, Search, Trash2 } from "lucide-react";
import React, { useEffect, useRef } from "react";
import { useViewport } from "../../core/use-viewport.ts";
import { byRecency, phoneArea, phoneCards, phoneFront } from "../../wm/horizon-layout.ts";
import { newApp } from "../apps/forge/launch.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { useHorizonPrefs } from "./prefs.ts";

const closeOverlays = () => {
  wmStore.setLauncher(false);
  wmStore.setCommandPalette(false);
  wmStore.setMissionControl(false);
  wmStore.setNotificationCenter(false);
};
export const goHome = () => {
  closeOverlays();
  wmStore.minimizeAllInWorkspace(true);
};

type Snapshot = ReturnType<typeof wmStore.getSnapshot>;
/** What the system "back" gesture leaves first, topmost first. */
function closeTop(s: Snapshot): void {
  if (s.contextMenu) wmStore.setContextMenu(null);
  else if (s.commandPaletteOpen) wmStore.setCommandPalette(false);
  else if (s.launcherOpen) wmStore.setLauncher(false);
  else if (s.controlCenterOpen) wmStore.setControlCenter(false);
  else if (s.notificationCenterOpen) wmStore.setNotificationCenter(false);
  else if (s.missionControlOpen) wmStore.setMissionControl(false);
  else if (s.horizonHistoryOpen) wmStore.setHorizonHistory(false);
  else {
    const front = phoneFront(s.windows);
    if (front?.horizonDrawerOpen) wmStore.closeHorizonDrawer(front.id);
    else if (front) wmStore.minimizeWindow(front.id);
  }
}
const somethingOpen = (s: Snapshot): boolean =>
  !!(
    s.contextMenu ||
    s.commandPaletteOpen ||
    s.launcherOpen ||
    s.controlCenterOpen ||
    s.notificationCenterOpen ||
    s.missionControlOpen ||
    s.horizonHistoryOpen ||
    phoneFront(s.windows)
  );

/**
 * The phone's back gesture goes back inside the system instead of leaving the
 * page: one history entry stands in front of the page while something is open.
 */
function useSystemBack(open: boolean): void {
  const guard = useRef({ entry: false, leaving: false });
  useEffect(() => {
    const g = guard.current;
    const onPop = () => {
      if (g.leaving) g.leaving = false;
      else if (g.entry) closeTop(wmStore.getSnapshot());
      else return;
      g.entry = false;
      if (somethingOpen(wmStore.getSnapshot())) {
        history.pushState({ horizon: true }, "");
        g.entry = true;
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    const g = guard.current;
    if (open && !g.entry && !g.leaving) {
      history.pushState({ horizon: true }, "");
      g.entry = true;
    } else if (!open && g.entry) {
      g.entry = false;
      g.leaving = true;
      history.back();
    }
  }, [open]);
}

export function PhoneShell() {
  const wm = useWm();
  const { light } = useHorizonPrefs();
  const front = phoneFront(wm.windows);
  const count = wm.windows.length;
  useSystemBack(somethingOpen(wm));

  // The browser's own bar takes the colour of what is under it.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;
    const before = meta.content;
    meta.content = light ? "#e9eeea" : front ? "#141f26" : "#122630";
    return () => {
      meta.content = before;
    };
  }, [light, !!front]);

  const swipe = useRef<{ x: number; y: number; done: boolean } | null>(null);
  const onSwipe = (e: React.PointerEvent) => {
    const s = swipe.current;
    if (!s || s.done) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (dy < -36 && Math.abs(dy) > Math.abs(dx)) {
      s.done = true;
      if (count) wmStore.setMissionControl(true);
    } else if (Math.abs(dx) > 70 && front && count > 1) {
      s.done = true;
      const order = [...wm.windows].sort((a, b) => a.id.localeCompare(b.id));
      const i = order.findIndex((w) => w.id === front.id);
      wmStore.focusWindow(order[(i + (dx < 0 ? 1 : -1) + count) % count]!.id);
    }
  };

  const at = wm.missionControlOpen ? "windows" : wm.commandPaletteOpen ? "search" : front || wm.launcherOpen ? "" : "home";
  const tab = (id: string, label: string, icon: React.ReactNode, run: () => void, note = label) => (
    <button key={id} aria-label={note} aria-current={at === id ? "page" : undefined} onClick={run}>
      {icon}
      <span aria-hidden="true">{label}</span>
    </button>
  );
  return (
    <>
      <nav
        className="hz-nav"
        aria-label="Navigation"
        onPointerDown={(e) => {
          swipe.current = { x: e.clientX, y: e.clientY, done: false };
        }}
        onPointerMove={onSwipe}
        onClickCapture={(e) => {
          if (swipe.current?.done) e.stopPropagation();
          swipe.current = null;
        }}
      >
        {tab("home", "Accueil", <Home size={22} />, goHome)}
        {tab("create", "Créer", <Plus size={22} />, () => {
          closeOverlays();
          void newApp();
        })}
        {tab("search", "Chercher", <Search size={22} />, () => {
          const open = !wm.commandPaletteOpen;
          closeOverlays();
          wmStore.setCommandPalette(open);
        })}
        {tab(
          "windows",
          "Fenêtres",
          <span className="hz-nav-count">
            <Layers size={22} />
            {count > 0 && <b>{count}</b>}
          </span>,
          () => {
            const open = !wm.missionControlOpen;
            closeOverlays();
            wmStore.setMissionControl(open);
          },
          `Fenêtres ouvertes : ${count}`,
        )}
      </nav>
      {wm.missionControlOpen && <PhoneSwitcher />}
    </>
  );
}

const cards = () => [...document.querySelectorAll<HTMLElement>("[data-horizon-window]")];

/**
 * App switcher. The cards are the live windows themselves, posed by the window
 * frames; this only follows the finger: sideways to browse, up to close.
 */
function PhoneSwitcher() {
  const wm = useWm();
  const vp = useViewport();
  const { step } = phoneCards(phoneArea(vp));
  const count = wm.windows.length;
  const pos = useRef(0);
  const order = [...wm.windows].sort(byRecency).map((w) => w.id);
  const live = useRef({ step, count, order });
  live.current = { step, count, order };

  const slide = (x: number) => {
    pos.current = x;
    for (const el of cards()) el.style.setProperty("--hz-card-x", `${x}px`);
  };
  const settle = (x: number) => {
    const { step, count } = live.current;
    slide(-Math.max(0, Math.min(count - 1, Math.round(-x / step))) * step);
  };

  useEffect(() => settle(pos.current), [step, count]);
  useEffect(() => {
    const root = document.documentElement;
    let g: { x: number; y: number; from: number; t: number; axis: "" | "x" | "y"; card: HTMLElement | null } | null = null;
    let dragged = false;
    const down = (e: PointerEvent) => {
      const target = e.target as Element;
      dragged = false;
      if (!e.isPrimary || target.closest("button, nav, [role=alertdialog]")) return;
      g = { x: e.clientX, y: e.clientY, from: pos.current, t: e.timeStamp, axis: "", card: target.closest("[data-horizon-window]") };
    };
    const move = (e: PointerEvent) => {
      if (!g || !e.isPrimary) return;
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (!g.axis) {
        if (Math.hypot(dx, dy) < 9) return;
        g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        dragged = true;
        root.dataset.switching = "";
      }
      if (g.axis === "x") {
        const min = -(live.current.count - 1) * live.current.step;
        const x = g.from + dx;
        slide(x > 0 ? x / 3 : x < min ? min + (x - min) / 3 : x);
      } else g.card?.style.setProperty("--hz-card-y", `${Math.min(0, dy)}px`);
    };
    const up = (e: PointerEvent) => {
      if (!g || !e.isPrimary) return;
      const { axis, card, x, y, t } = g;
      g = null;
      delete root.dataset.switching;
      const speed = 1 / Math.max(1, e.timeStamp - t);
      if (axis === "x") {
        const flick = (e.clientX - x) * speed;
        settle(pos.current + (Math.abs(flick) > 0.35 ? Math.sign(flick) * live.current.step * 0.5 : 0));
      } else if (axis === "y" && card) {
        const dy = e.clientY - y;
        card.style.removeProperty("--hz-card-y");
        if (e.type !== "pointercancel" && (dy < -120 || dy * speed < -0.5))
          card.querySelector<HTMLButtonElement>("[data-card-close]")?.click();
      }
    };
    const click = (e: MouseEvent) => {
      // The click that ends a drag is not a tap; the one that closes a card comes from us.
      if (dragged && e.isTrusted) {
        dragged = false;
        e.stopPropagation();
        e.preventDefault();
      }
    };
    const focus = (e: FocusEvent) => {
      const id = (e.target as Element).closest?.("[data-horizon-window]")?.getAttribute("data-horizon-window");
      const i = id ? live.current.order.indexOf(id) : -1;
      if (i >= 0) slide(-i * live.current.step);
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    document.addEventListener("click", click, true);
    document.addEventListener("focusin", focus);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      document.removeEventListener("click", click, true);
      document.removeEventListener("focusin", focus);
      delete root.dataset.switching;
      for (const el of cards()) {
        el.style.removeProperty("--hz-card-x");
        el.style.removeProperty("--hz-card-y");
      }
    };
  }, []);

  return (
    <>
      <div className="hz-switcher-back" onClick={() => wmStore.setMissionControl(false)} />
      <header className="hz-switcher-head">
        <h2>{count ? "Fenêtres ouvertes" : "Aucune fenêtre ouverte"}</h2>
        {count > 1 && (
          <button
            className="hz-btn"
            onClick={() => {
              // Each card asks for itself when it holds unsaved work.
              for (const b of document.querySelectorAll<HTMLButtonElement>("[data-card-close]")) b.click();
            }}
          >
            <Trash2 size={15} aria-hidden="true" /> Tout fermer
          </button>
        )}
      </header>
    </>
  );
}
