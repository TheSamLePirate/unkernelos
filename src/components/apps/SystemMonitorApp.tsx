import { Copy } from "lucide-react";
import React from "react";
import { useVmState } from "../../core/runtime.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { Tool } from "../horizon/Tool.tsx";

function size(n: number): string {
  const units = ["o", "Ko", "Mo", "Go"];
  let i = 0;
  for (; n >= 1024 && i < 3; i++) n /= 1024;
  return `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${units[i]}`;
}

function duration(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return `${Math.floor(ms / 1000)} s`;
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

const Fact: React.FC<{ name: string; hint?: string; children: React.ReactNode }> = ({ name, hint, children }) => (
  <div title={hint} className="min-w-0">
    <dt className="text-xs text-zinc-400">{name}</dt>
    <dd className="truncate text-[17px] font-semibold tabular-nums text-zinc-100">{children}</dd>
  </div>
);

export const SystemMonitorApp: React.FC = () => {
  const vm = useVmState();
  const st = vm.stats;
  const log = vm.kernelLogs.join("\n");

  return (
    <div className="@container flex h-full w-full flex-col overflow-hidden hz-app">
      <dl className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-4 p-4 @lg:grid-cols-3 @3xl:grid-cols-6">
        <Fact name="Allumé depuis">{st ? duration(st.uptimeMs) : "0 s"}</Fact>
        <Fact name="Processeurs" hint={st?.jit ? `${st.jit.compiled} blocs compilés, ${st.jit.live} actifs, ${Math.round(st.jit.compileMs)} ms` : undefined}>{vm.cpus}</Fact>
        <Fact name="Mémoire">{size(vm.memoryMiB * 1024 * 1024)}</Fact>
        <Fact name="Disque" hint={st?.block ? `Lu ${size(st.block.bytesRead)}, écrit ${size(st.block.bytesWritten)}` : undefined}>
          {size(st?.block ? st.block.bytesRead + st.block.bytesWritten : 0)}
        </Fact>
        <Fact name="Réseau" hint={vm.wispActiveUrl || undefined}>{vm.wispActiveUrl ? size(st?.net ? st.net.rx + st.net.tx : 0) : "Hors ligne"}</Fact>
        <Fact name="Affichage 3D" hint={vm.webgpuAvailable ? "WebGPU disponible" : "Sans WebGPU"}>
          {vm.glStatus?.state === "ready" ? "Actif" : vm.glStatus?.state === "idle" || vm.glStatus?.state === "loading" ? "À la demande" : "Absent"}
        </Fact>
      </dl>
      <div className="flex shrink-0 items-center justify-between border-t border-white/10 py-1 pr-2 pl-4">
        <h2 className="text-[13px] font-semibold" title="dmesg, console hvc0">Journal du système</h2>
        <Tool
          label="Copier le journal"
          press={() =>
            void navigator.clipboard.writeText(log).then(
              () => wmStore.pushToast("Copié", "Le journal est dans le presse-papiers.", "success"),
              () => {},
            )
          }
        >
          <Copy />
        </Tool>
      </div>
      <pre className="min-h-0 flex-1 overflow-y-auto bg-(--hz-app-well) p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-300 select-text">
        {log || "Linux n’a encore rien écrit."}
      </pre>
    </div>
  );
};
