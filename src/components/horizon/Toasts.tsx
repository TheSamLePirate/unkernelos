import { CircleAlert, CircleCheck, ExternalLink, Info, TriangleAlert, X } from "lucide-react";
import React from "react";
import { runToastAction, useWm, wmStore, type ToastItem } from "../../wm/wm-store.ts";

const ICONS: Readonly<Record<ToastItem["level"], typeof Info>> = {
  info: Info,
  success: CircleCheck,
  warn: TriangleAlert,
  error: CircleAlert,
};

/** Short messages at the top right (under the clock), or across the top of a phone. */
export function Toasts() {
  const { toasts } = useWm();
  return (
    <ol className="hz-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <li key={t.id} data-level={t.level}>
          {React.createElement(ICONS[t.level], { size: 18, "aria-hidden": true })}
          <div>
            <strong>{t.title}</strong>
            {t.message && <p>{t.message}</p>}
            {t.action && (
              <button type="button" className="hz-btn" onClick={() => runToastAction(t.action!)}>
                {t.action.label}
                {t.action.url && <ExternalLink size={14} aria-hidden="true" />}
              </button>
            )}
          </div>
          <button type="button" className="hz-icon-btn" aria-label="Fermer le message" onClick={() => wmStore.dismissToast(t.id)}>
            <X size={16} />
          </button>
        </li>
      ))}
    </ol>
  );
}
