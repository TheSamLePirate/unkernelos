import { Activity, Copy, ExternalLink, LogOut } from "lucide-react";
import { Effect } from "effect";
import React, { useState } from "react";
import type { TailscaleStatus } from "unkernel";
import { getCompanionConfig } from "../../../core/companion-config.ts";
import { DEFAULT_WISP_SERVERS } from "../../../core/net-config.ts";
import { appRuntime, useVm, VmService } from "../../../core/runtime.ts";
import type { VmApi } from "../../../core/vm-service.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { Button, ConfirmButton, Note, Row, SecretRow, Section, SelectRow, TextRow, ToggleRow } from "./kit.tsx";
import { updateConfig, updateCredentials, useConfig, useCredentials } from "./use-config.ts";

const withVm = <A,>(f: (vm: VmApi) => A): Promise<A> => appRuntime.runPromise(Effect.map(VmService, f));

const STATE: Readonly<Record<TailscaleStatus["state"], string>> = {
  idle: "À l’arrêt",
  starting: "Démarrage",
  "needs-login": "Attend votre connexion",
  "needs-machine-auth": "Attend l’accord de l’administrateur du réseau",
  connecting: "Connexion",
  running: "Connectée",
  stopped: "Arrêtée",
  "logged-out": "Déconnectée",
};

const wispProblem = (raw: string): string | null => {
  for (const s of raw.split(",").map((x) => x.trim()).filter(Boolean)) {
    try {
      const u = new URL(s);
      if (u.protocol !== "wss:" && !(u.protocol === "ws:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return "L’adresse doit commencer par wss://";
    } catch {
      return "Cette adresse n’est pas valable.";
    }
  }
  return null;
};

const copy = (text: string) =>
  void navigator.clipboard?.writeText(text).then(
    () => wmStore.pushToast("Copié", text, "info"),
    () => wmStore.pushToast("Copie refusée", "Sélectionnez le texte et copiez-le à la main.", "warn"),
  );

const Tailscale: React.FC = () => {
  const cfg = useConfig();
  const creds = useCredentials();
  const status = useVm((s) => s.tailscale);
  const login = useVm((s) => s.tailscaleLoginUrl);
  const running = useVm((s) => s.phase === "running");
  const on = status?.state === "running";
  const setExit = (node: string) => {
    updateConfig({ tailscaleExitNode: node });
    // The running node changes at once; the saved choice is for the next start.
    void withVm((vm) => vm.getHandle()?.tailscale?.setExitNode(node || null)).catch(() => {});
  };
  return (
    <Section title="Tailscale" intro="Relie la machine à votre réseau privé : elle atteint vos autres ordinateurs, et eux l’atteignent.">
      <ToggleRow label="Rejoindre mon réseau Tailscale" checked={cfg.tailscale} disabled={!cfg.net} onChange={(tailscale) => updateConfig({ tailscale })} />
      {cfg.tailscale ? (
        <>
          {login ? (
            <Note tone="warn">
              <strong>Une dernière étape : autorisez cette machine.</strong>
              <p>Ouvrez la page de connexion de Tailscale, ici ou sur votre téléphone, et acceptez « {cfg.tailscaleHostname || "unkernelos"} ».</p>
              <p className="uk-mono" style={{ userSelect: "text" }}>
                {login}
              </p>
              <div className="uk-actions">
                <a className="uk-btn" data-kind="primary" href={login} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
                  <ExternalLink aria-hidden /> Se connecter
                </a>
                <Button icon={Copy} onClick={() => copy(login)}>
                  Copier l’adresse
                </Button>
              </div>
            </Note>
          ) : null}
          <Row
            label="État"
            hint={
              status?.error ? (
                <span className="uk-danger">{status.error}</span>
              ) : on ? (
                `${status.name.replace(/\.$/, "")} · ${status.addresses[0] ?? ""} · ${status.peers.filter((p) => p.online).length} appareils en ligne`
              ) : !status ? (
                "Démarre avec la machine."
              ) : null
            }
          >
            <span className={on ? "uk-ok" : "uk-muted"}>{status ? STATE[status.state] : running ? "Au prochain démarrage" : "Machine arrêtée"}</span>
            {on ? (
              <Button icon={Copy} aria-label="Copier l’adresse de la machine" onClick={() => copy(status.addresses[0] ?? status.name)} />
            ) : null}
          </Row>
          {on ? (
            <SelectRow
              label="Sortie vers Internet"
              hint={
                status.exitNode && !status.exitNode.usable
                  ? `« ${status.exitNode.selected} » ne répond pas : l’accès à Internet est coupé tant qu’il est choisi.`
                  : "Fait passer tout le trafic de la machine par un de vos appareils (nœud de sortie)."
              }
              value={cfg.tailscaleExitNode}
              options={[
                { value: "", label: "Directement, par le relais" },
                ...status.exitNodes.map((n) => ({ value: n.name, label: `${n.hostname || n.name}${n.online === false ? " (hors ligne)" : ""}` })),
                ...(cfg.tailscaleExitNode && !status.exitNodes.some((n) => n.name === cfg.tailscaleExitNode)
                  ? [{ value: cfg.tailscaleExitNode, label: `${cfg.tailscaleExitNode} (absent)` }]
                  : []),
              ]}
              onChange={setExit}
            />
          ) : null}
          <TextRow label="Nom de la machine" value={cfg.tailscaleHostname} placeholder="unkernelos" onSave={(tailscaleHostname) => updateConfig({ tailscaleHostname })} />
          <SecretRow
            label="Clé d’authentification"
            hint="Facultatif : connecte la machine sans passer par la page. Se crée dans la console Tailscale. Gardée dans ce navigateur."
            placeholder="tskey-auth-…"
            value={creds.tailscaleAuthKey}
            onSave={(tailscaleAuthKey) => void updateCredentials({ tailscaleAuthKey })}
          />
          {on ? (
            <Row label="Quitter ce réseau" hint="La machine devra être autorisée à nouveau." stack>
              <ConfirmButton
                icon={LogOut}
                confirm="Déconnecter"
                question="Déconnecter la machine de votre réseau Tailscale ?"
                onConfirm={async () => {
                  await withVm((vm) => vm.getHandle()?.tailscale?.logout());
                  updateConfig({ tailscale: false, tailscaleExitNode: "" });
                }}
              >
                Déconnecter
              </ConfirmButton>
            </Row>
          ) : null}
        </>
      ) : null}
    </Section>
  );
};

export const NetworkSection: React.FC = () => {
  const cfg = useConfig();
  const active = useVm((s) => s.wispActiveUrl);
  const companion = getCompanionConfig();
  const [test, setTest] = useState<{ busy?: boolean; results?: { url: string; ms: number | null; error?: string }[] }>({});
  const problem = wispProblem(cfg.wispUrl);
  const servers = companion ? [companion.wispUrl] : cfg.wispUrl.trim() && !problem ? cfg.wispUrl.split(",").map((s) => s.trim()).filter(Boolean) : [...DEFAULT_WISP_SERVERS];

  const run = async () => {
    setTest({ busy: true });
    const results = await Promise.all(
      servers.map(async (url) => {
        const r = await appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (v) => v.testWispLatency(url))));
        return r._tag === "Right" ? { url, ms: r.right } : { url, ms: null, error: r.left.message };
      }),
    );
    setTest({ results });
  };

  return (
    <>
      <Section title="Accès à Internet" intro="Un navigateur ne peut pas ouvrir de connexion réseau lui-même : la machine passe par un relais.">
        <ToggleRow label="Relier la machine à Internet" checked={cfg.net} onChange={(net) => updateConfig({ net })} />
        <Note>
          <strong>Ce que le relais voit :</strong> le nom des sites et les ports que la machine contacte, et l’heure. <strong>Ce qu’il ne voit pas :</strong> le contenu des connexions
          chiffrées (https, ssh, git). Une connexion non chiffrée (http) lui est lisible.
        </Note>
        {companion ? (
          <Row label="Relais" hint="Celui de l’app unkernelOS Companion, sur votre Mac. Aucun relais distant n’est utilisé." />
        ) : (
          <TextRow
            label="Adresse du relais"
            hint={problem ? <span className="uk-danger">{problem}</span> : `Vide : le relais public par défaut (${DEFAULT_WISP_SERVERS.map((s) => new URL(s).hostname).join(", ")}). Plusieurs adresses se séparent par une virgule.`}
            mono
            value={cfg.wispUrl}
            placeholder="wss://relais.exemple.fr/"
            onSave={(wispUrl) => updateConfig({ wispUrl })}
          />
        )}
        <Row
          label="Temps de réponse"
          hint={
            test.results
              ? test.results.map((r) => (
                  <span key={r.url} style={{ display: "block" }} className={r.ms === null ? "uk-danger" : undefined}>
                    {new URL(r.url).hostname} : {r.ms === null ? `pas de réponse (${r.error})` : `${r.ms} ms${r.ms < 300 ? ", rapide" : r.ms < 900 ? ", correct" : ", lent"}`}
                  </span>
                ))
              : active
                ? `Relais en service : ${active.replace(/^wss?:\/\//, "").replace(/\/$/, "")}`
                : "Le temps d’ouvrir une connexion au relais."
          }
        >
          <Button icon={Activity} busy={test.busy} onClick={() => void run()}>
            Mesurer
          </Button>
        </Row>
        <ToggleRow
          label="npm et PyPI en direct"
          hint="Votre navigateur télécharge lui-même les paquets JavaScript et Python : bien plus rapide, et sans passer par le relais."
          checked={cfg.fetchRoutes}
          onChange={(fetchRoutes) => updateConfig({ fetchRoutes })}
        />
      </Section>
      <Tailscale />
    </>
  );
};
