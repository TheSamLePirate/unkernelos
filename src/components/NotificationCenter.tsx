import { ExternalLink, X } from "lucide-react";
import React, { useRef } from "react";
import { runToastAction, useWm, wmStore } from "../wm/wm-store.ts";
import { usePanelFocus } from "./horizon/use-panel-focus.ts";

const close = (): void => wmStore.setNotificationCenter(false);

const Panel: React.FC = () => {
  const { notificationHistory: notes } = useWm();
  const panel = useRef<HTMLElement>(null);
  usePanelFocus(true, panel, close);
  return (
    <>
      <div className="hz-scrim" style={{ background: "none" }} onClick={close} />
      <aside ref={panel} className="hz-surface hz-side" role="dialog" aria-label="Notifications">
        <div className="hz-surface-head">
          <h2>Notifications</h2>
          <span style={{ marginLeft: "auto" }}>
            {notes.length > 0 && (
              <button type="button" className="hz-btn" onClick={() => wmStore.clearNotifications()}>
                Tout effacer
              </button>
            )}
          </span>
          <button type="button" className="hz-icon-btn" aria-label="Fermer" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="hz-side-scroll">
          {notes.length === 0 ? (
            <p className="hz-empty">Rien de nouveau.</p>
          ) : (
            <ul className="hz-notes-list">
              {notes.map((n) => (
                <li key={n.id} data-level={n.level}>
                  <div>
                    <strong>{n.title}</strong>
                    <time>{new Date(n.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</time>
                  </div>
                  <p>{n.message}</p>
                  {n.action && (
                    <button
                      type="button"
                      className="hz-btn"
                      onClick={() => runToastAction(n.action!)}
                    >
                      {n.action.label}
                      {n.action.url && <ExternalLink size={14} />}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
};

export const NotificationCenter: React.FC = () => (useWm().notificationCenterOpen ? <Panel /> : null);
