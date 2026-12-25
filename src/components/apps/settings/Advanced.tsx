import { RotateCcw, Trash2 } from "lucide-react";
import { kernelOptionsProblem } from "../../../core/kernel-options.ts";
import { Effect } from "effect";
import { agentStore } from "../../../core/forge/agent-store.ts";
import React from "react";
import { appRuntime, GithubAuthService, SettingsService, useVm, VmService } from "../../../core/runtime.ts";
import type { UnkernelConfig } from "../../../core/schema.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { ConfirmButton, Row, Section, SelectRow, TextRow, ToggleRow } from "./kit.tsx";
import { updateConfig, useConfig } from "./use-config.ts";

const SYSTEMS: readonly { readonly value: UnkernelConfig["distro"]; readonly label: string }[] = [
  { value: "debian", label: "Debian 13 (conseillé)" },
  { value: "alpine", label: "Alpine (très léger)" },
  { value: "none", label: "Aucun : un simple shell" },
];

export const AdvancedSection: React.FC = () => {
  const cfg = useConfig();
  const isolated = useVm((s) => s.crossOriginIsolated);
  const transport = useVm((s) => s.transport);
  return (
    <>
      <Section title="Système" intro="Ces réglages comptent au prochain démarrage.">
        <SelectRow
          label="Système Linux"
          hint={cfg.distro === "debian" ? "Complet : applications graphiques, catalogue, agents." : "Le catalogue et les fenêtres Linux demandent Debian."}
          value={cfg.distro}
          options={SYSTEMS}
          onChange={(distro) => updateConfig({ distro })}
        />
        <ToggleRow
          label="Démarrage de secours"
          hint="Démarre un système minimal sans vos modifications, pour réparer une machine qui ne démarre plus. Vos fichiers restent accessibles dans /data."
          checked={cfg.safeMode}
          onChange={(safeMode) => updateConfig({ safeMode })}
        />
        <TextRow label="Options du noyau" hint={kernelOptionsProblem(cfg.cmdlineAppend) ?? "Ajoutées à la ligne de commande de Linux."} mono value={cfg.cmdlineAppend} placeholder="quiet" onSave={(cmdlineAppend) => updateConfig({ cmdlineAppend })} />
      </Section>
      <Section title="Moteur" intro={`Isolation de la page : ${isolated ? "active" : "absente"}. Transport en cours : ${transport}.`}>
        <ToggleRow label="Traduire le code en WebAssembly (JIT)" hint="Éteint, tout est bien plus lent. Utile seulement pour chercher une panne." checked={cfg.jit} onChange={(jit) => updateConfig({ jit })} />
        <ToggleRow label="Faire tourner la machine à part" hint="Dans un worker : la page reste fluide. Nécessaire pour plusieurs processeurs et pour le stockage rapide." checked={cfg.worker} onChange={(worker) => updateConfig({ worker })} />
        <ToggleRow label="Mémoire partagée avec la page" hint="Moins de copies entre la machine et l’affichage." checked={cfg.shared} disabled={!cfg.worker || !isolated} onChange={(shared) => updateConfig({ shared })} />
        <ToggleRow label="Programmes WebAssembly natifs" hint="Les fichiers .wasm lancés dans la machine sont exécutés directement par le navigateur." checked={cfg.wasi} onChange={(wasi) => updateConfig({ wasi })} />
      </Section>
      <Section title="Remettre à zéro">
        <Row label="Rétablir les réglages d’origine" hint="Vos comptes et votre disque ne changent pas." stack>
          <ConfirmButton
            icon={RotateCcw}
            confirm="Rétablir"
            question="Remettre tous les réglages à leur valeur d’origine ?"
            onConfirm={async () => {
              await appRuntime.runPromise(Effect.flatMap(SettingsService, (s) => s.resetConfig));
              wmStore.pushToast("Réglages d’origine rétablis", "Redémarrez la machine pour les appliquer tous.", "success");
            }}
          >
            Rétablir
          </ConfirmButton>
        </Row>
        <Row label="Oublier les comptes et les clés" hint="Les efface de ce navigateur et de la machine, comptes des agents compris." stack>
          <ConfirmButton
            icon={Trash2}
            kind="danger"
            confirm="Oublier"
            question="Effacer toutes les clés et tous les jetons enregistrés ?"
            onConfirm={async () => {
              await appRuntime.runPromise(Effect.flatMap(GithubAuthService, (g) => g.signOut()));
              const empty = await appRuntime.runPromise(Effect.flatMap(SettingsService, (s) => s.clearCredentials));
              await appRuntime.runPromise(Effect.flatMap(VmService, (v) => v.syncCredentials(empty)));
              await agentStore.forgetAll();
              wmStore.pushToast("Comptes oubliés", "Plus aucune clé dans ce navigateur.", "success");
            }}
          >
            Oublier
          </ConfirmButton>
        </Row>
      </Section>
    </>
  );
};
