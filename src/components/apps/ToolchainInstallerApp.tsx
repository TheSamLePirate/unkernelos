/** Languages and tools, in their own window: the Store's list, with sets to install at once and the log. */
import { Layers, RefreshCw } from "lucide-react";
import React, { useState } from "react";
import { useVm } from "../../core/runtime.ts";
import { CORE_DEV_STACK, type ToolId } from "../../core/toolchain-service.ts";
import { Button, SearchField } from "./settings/kit.tsx";
import "./store/store.css";
import { installTools, refreshTools, ToolchainList, useToolchains } from "./store/Toolchains.tsx";

const SCIENCE: readonly ToolId[] = ["rust", "ocaml", "py-science", "sqlite"];

export const ToolchainInstallerApp: React.FC = () => {
  const tc = useToolchains();
  const running = useVm((s) => s.phase === "running");
  const [query, setQuery] = useState("");
  const missing = (ids: readonly ToolId[]) => ids.filter((id) => tc.tools[id].status !== "installed");
  const sets = [
    { label: "Tout pour le web et les agents", ids: missing(CORE_DEV_STACK) },
    { label: "Rust, OCaml et calcul", ids: missing(SCIENCE) },
  ].filter((s) => s.ids.length > 0);
  return (
    <div className="uk">
      <header className="st-head">
        <div className="st-head-top">
          <div>
            <h1 style={{ fontSize: "var(--hz-text-l, 15px)", fontWeight: 600 }}>Langages et outils</h1>
            <p className="uk-muted uk-small">Installés sur le disque de la machine, ils y restent.</p>
          </div>
          <div className="uk-actions">
            <SearchField value={query} onChange={setQuery} label="Chercher un outil" />
            <Button kind="quiet" icon={RefreshCw} aria-label="Vérifier à nouveau" disabled={!running} onClick={refreshTools} />
          </div>
        </div>
        {sets.length ? (
          <div className="uk-actions">
            {sets.map((s) => (
              <Button key={s.label} icon={Layers} disabled={tc.busy || !running} onClick={() => installTools(s.ids)}>
                {s.label}
              </Button>
            ))}
          </div>
        ) : null}
      </header>
      <div className="uk-scroll st-body">
        <ToolchainList query={query} />
        {tc.logs.length ? (
          <details style={{ marginTop: 18 }}>
            <summary className="uk-muted" style={{ cursor: "pointer", minHeight: 32 }}>
              Journal
            </summary>
            <pre className="uk-log" tabIndex={0}>
              {tc.logs.join("\n")}
            </pre>
          </details>
        ) : null}
      </div>
    </div>
  );
};
