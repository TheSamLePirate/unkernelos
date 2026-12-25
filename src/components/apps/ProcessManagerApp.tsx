/** What runs in the machine: programs, ports and addresses, disks and variables. */
import { Effect } from "effect";
import { Globe, Pause, Play } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cpuPercents, parseSample, SAMPLE_SCRIPT, type MachineSample, type ProcessSample } from "../../core/linux-apps/processes.ts";
import { appRuntime, useVmState, VmService } from "../../core/runtime.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { Button, formatBytes, Progress, Row, SearchField, Section, Segmented } from "./settings/kit.tsx";

type Tab = "programs" | "network" | "system";
type SortKey = "name" | "cpu" | "mem";
const REFRESH_MS = 2500;

const run = (script: string) => appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (v) => v.execShell(script))));

/** Refreshes while the page is visible; null until the machine answered. */
function useMachine(live: boolean) {
  const phase = useVmState().phase;
  const [state, setState] = useState<{ sample: MachineSample; cpu: ReadonlyMap<number, number> } | null>(null);
  const last = useRef<MachineSample | null>(null);
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const res = await run(SAMPLE_SCRIPT);
    busy.current = false;
    if (res._tag === "Left") return;
    const sample = parseSample(res.right.stdout);
    setState({ sample, cpu: cpuPercents(last.current, sample) });
    last.current = sample;
  }, []);
  useEffect(() => {
    if (phase !== "running" || !live) return;
    void refresh();
    // The first processor figures need two samples: do not wait a whole turn.
    const soon = setTimeout(() => void refresh(), 900);
    const id = setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    return () => {
      clearTimeout(soon);
      clearInterval(id);
    };
  }, [phase, live, refresh]);
  return { phase, refresh, sample: state?.sample ?? null, cpu: state?.cpu ?? new Map<number, number>() };
}

const percent = (n: number | undefined) => (n === undefined ? "…" : n < 0.05 ? "0 %" : `${n < 10 ? n.toFixed(1).replace(".", ",") : Math.round(n)} %`);

const Programs: React.FC<{ machine: ReturnType<typeof useMachine> }> = ({ machine: { sample, cpu, refresh } }) => {
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("cpu");
  /** Asked to stop and still there: the next press forces it. */
  const [asked, setAsked] = useState<ReadonlySet<number>>(new Set());

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (sample?.processes ?? []).filter(
      (p) => (q ? `${p.pid} ${p.args}`.toLowerCase().includes(q) : scope === "all" || p.user === "user") && (scope === "all" || !p.kernel),
    );
    const by: Record<SortKey, (a: ProcessSample, b: ProcessSample) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      cpu: (a, b) => Math.round((cpu.get(b.pid) ?? 0) - (cpu.get(a.pid) ?? 0)) || b.rssBytes - a.rssBytes,
      mem: (a, b) => b.rssBytes - a.rssBytes,
    };
    return list.sort(by[sort]);
  }, [sample, cpu, query, scope, sort]);

  const stop = async (p: ProcessSample) => {
    const force = asked.has(p.pid);
    const signal = `kill -${force ? "KILL" : "TERM"} ${p.pid}`;
    const res = await run(p.user === "user" ? signal : `sudo -n ${signal}`);
    if (res._tag === "Left" || res.right.exitCode !== 0) wmStore.pushToast(p.name, "Ce programme n’a pas pu être arrêté.", "error");
    else setAsked((s) => new Set(s).add(p.pid));
    await refresh();
  };

  return (
    <>
      <div className="uk-toolbar">
        <div className="uk-grow">
          <SearchField value={query} onChange={setQuery} label="Nom ou numéro" />
        </div>
        <Segmented
          label="Programmes affichés"
          value={scope}
          onChange={setScope}
          options={[
            { value: "mine", label: "Les vôtres" },
            { value: "all", label: "Tous" },
          ]}
        />
      </div>
      <div className="uk-scroll">
        <div className="pm-head">
          {(
            [
              ["name", "Programme"],
              ["cpu", "CPU"],
              ["mem", "Mémoire"],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" className="uk-truncate" aria-pressed={sort === key} title={`Trier : ${label}`} onClick={() => setSort(key)}>
              {label}
            </button>
          ))}
          <span />
        </div>
        {rows.map((p) => (
          <div key={p.pid} className="pm-row">
            <div style={{ minWidth: 0 }}>
              <div className="uk-truncate">
                {p.name} <span className="uk-dim uk-small uk-num">{p.pid}</span>
              </div>
              <div className="uk-dim uk-small uk-mono uk-truncate" title={p.args}>
                {p.args}
              </div>
            </div>
            <span className="uk-num">{percent(cpu.get(p.pid))}</span>
            <span className="uk-num uk-muted">{p.kernel ? "" : formatBytes(p.rssBytes)}</span>
            {p.pid > 1 && !p.kernel ? (
              <Button kind={asked.has(p.pid) ? "danger" : "quiet"} aria-label={`${asked.has(p.pid) ? "Forcer l’arrêt de" : "Arrêter"} ${p.name} (${p.pid})`} onClick={() => void stop(p)}>
                {asked.has(p.pid) ? "Forcer" : "Arrêter"}
              </Button>
            ) : (
              <span />
            )}
          </div>
        ))}
        {rows.length === 0 ? <p className="uk-empty">{sample ? "Aucun programme ne correspond." : "Lecture…"}</p> : null}
      </div>
    </>
  );
};

const NetworkTab: React.FC = () => {
  const vm = useVmState();
  return (
    <div className="uk-scroll uk-pad">
      <Section title="Serveurs en marche" intro="Les programmes de la machine qui attendent des connexions.">
        {vm.detectedPorts.length === 0 ? <Row label="Aucun serveur" hint="Lancez-en un, par exemple « npm run dev » : il apparaîtra ici." /> : null}
        {vm.detectedPorts.map((p) => (
          <Row key={p.port} label={<span className="uk-mono">127.0.0.1:{p.port}</span>}>
            <Button icon={Globe} onClick={() => wmStore.openPreview(p.port, "/")}>
              Ouvrir
            </Button>
          </Row>
        ))}
      </Section>
      <Section title="Échanges avec Internet">
        <Row label="Relais" hint={vm.wispActiveUrl || "Machine hors ligne."}>
          <Button onClick={() => wmStore.openApp("settings", { tab: "network" })}>Réglages réseau</Button>
        </Row>
        <Row label="Reçu">
          <span className="uk-num">{formatBytes(vm.stats?.net?.rx ?? 0)}</span>
        </Row>
        <Row label="Envoyé">
          <span className="uk-num">{formatBytes(vm.stats?.net?.tx ?? 0)}</span>
        </Row>
      </Section>
    </div>
  );
};

const uptime = (s: number) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);

const SystemTab: React.FC<{ sample: MachineSample | null }> = ({ sample }) => (
  <div className="uk-scroll uk-pad">
    <Section title="Machine">
      <Row label="Noyau">
        <span className="uk-mono">{sample?.kernelVersion || "…"}</span>
      </Row>
      <Row label="En marche depuis">
        <span className="uk-num">{sample ? uptime(sample.uptime) : "…"}</span>
      </Row>
    </Section>
    <Section title="Disques">
      {(sample?.disks ?? []).map((d) => (
        <Row key={d.mount} label={<span className="uk-mono">{d.mount}</span>} stack>
          <div style={{ width: "100%" }}>
            <Progress label={`Occupation de ${d.mount}`} percent={(d.used / d.total) * 100} />
            <div className="uk-small uk-muted uk-num" style={{ marginTop: 4 }}>
              {formatBytes(d.used)} utilisés sur {formatBytes(d.total)}
            </div>
          </div>
        </Row>
      ))}
    </Section>
    <Section title="Variables d’environnement" intro="Les clés et les jetons ne s’affichent jamais. Ils se changent dans Réglages, Comptes.">
      {(sample?.env ?? []).map((e) => (
        <Row key={e.name} label={<span className="uk-mono">{e.name}</span>} stack>
          <span className="uk-mono uk-small uk-muted" style={{ overflowWrap: "anywhere", userSelect: "text" }}>
            {e.secret ? "•••••••• (masquée)" : e.value || "vide"}
          </span>
        </Row>
      ))}
    </Section>
  </div>
);

export const ProcessManagerApp: React.FC = () => {
  const [tab, setTab] = useState<Tab>("programs");
  const [live, setLive] = useState(true);
  const machine = useMachine(live);

  return (
    <div className="uk">
      <div className="uk-toolbar">
        <Segmented
          label="Vue"
          value={tab}
          onChange={setTab}
          options={[
            { value: "programs", label: "Programmes" },
            { value: "network", label: "Réseau" },
            { value: "system", label: "Système" },
          ]}
        />
        <span className="uk-grow" style={{ flexBasis: 0 }} />
        <Button kind="quiet" icon={live ? Pause : Play} aria-pressed={!live} aria-label={live ? "Figer l’affichage" : "Reprendre l’affichage"} title={live ? "Figer l’affichage" : "Reprendre l’affichage"} onClick={() => setLive((v) => !v)} />
      </div>
      {machine.phase !== "running" ? (
        <p className="uk-empty">La machine Linux n’est pas démarrée.</p>
      ) : tab === "programs" ? (
        <Programs machine={machine} />
      ) : tab === "network" ? (
        <NetworkTab />
      ) : (
        <SystemTab sample={machine.sample} />
      )}
    </div>
  );
};
