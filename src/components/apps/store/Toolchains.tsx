/** Languages and tools for development, installed by the toolchain service. */
import { Effect } from "effect";
import { CheckCircle2 } from "lucide-react";
import React, { useEffect } from "react";
import { appRuntime, ToolchainService, useSubscriptionRef, useVm } from "../../../core/runtime.ts";
import { TOOLCHAIN_SPECS, type ToolId, type ToolchainSnapshot } from "../../../core/toolchain-service.ts";
import { Button } from "../settings/kit.tsx";
import { matches } from "./search.ts";

const EMPTY: ToolchainSnapshot = {
  tools: Object.fromEntries(TOOLCHAIN_SPECS.map((t) => [t.id, { id: t.id, status: "unknown", version: null, error: null }])) as ToolchainSnapshot["tools"],
  logs: [],
  busy: false,
};

const GROUPS = [
  ["runtime", "Langages"],
  ["science", "Calcul et données"],
  ["vcs", "Git et GitHub"],
  ["agent", "Agents de code"],
  ["graphics", "Interfaces graphiques"],
] as const;

export const refreshTools = () => appRuntime.runFork(Effect.flatMap(ToolchainService, (t) => t.refreshAll()));
export const installTools = (ids: readonly ToolId[]) =>
  appRuntime.runFork(Effect.flatMap(ToolchainService, (t) => (ids.length === 1 ? t.installTool(ids[0]!) : t.installStack(ids))).pipe(Effect.ignore));
export const useToolchains = () => useSubscriptionRef(Effect.map(ToolchainService, (t) => t.stateRef), EMPTY);

export const ToolchainList: React.FC<{ query: string }> = ({ query }) => {
  const tc = useToolchains();
  const running = useVm((s) => s.phase === "running");
  useEffect(() => {
    if (running) refreshTools();
  }, [running]);
  const found = TOOLCHAIN_SPECS.filter((t) => !query.trim() || matches(query, t.name, t.description, t.id));
  if (!found.length) return <div className="uk-empty">Aucun outil pour « {query} ».</div>;
  return (
    <>
      {GROUPS.map(([cat, label]) => {
        const items = found.filter((t) => t.category === cat);
        if (!items.length) return null;
        return (
          <section key={cat}>
            <h2>{label}</h2>
            <div className="st-grid">
              {items.map((t) => {
                const st = tc.tools[t.id];
                return (
                  <div className="st-item" key={t.id}>
                    <div className="st-main">
                      <span className="st-text">
                        <span className="st-name">
                          {t.name}
                          {st.status !== "installed" ? <small>{t.approxSize}</small> : null}
                        </span>
                        <span className={`st-line ${st.status === "error" ? "uk-danger" : ""}`}>{st.status === "error" ? st.error : t.description}</span>
                        {st.status === "installed" && st.version ? <span className="uk-dim uk-small uk-mono">{st.version}</span> : null}
                      </span>
                    </div>
                    {st.status === "installed" ? (
                      <span className="uk-actions uk-ok uk-small" style={{ gap: 5 }}>
                        <CheckCircle2 size={15} aria-hidden /> Prêt
                      </span>
                    ) : (
                      <Button busy={st.status === "installing"} disabled={tc.busy || !running || st.status === "unknown"} onClick={() => installTools([t.id])}>
                        {st.status === "installing" ? "Installation" : st.status === "error" ? "Réessayer" : "Installer"}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
};
