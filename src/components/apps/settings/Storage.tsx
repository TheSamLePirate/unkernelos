import { CloudDownload, Download, Pause, Play, RotateCcw, Trash2, Upload, Zap } from "lucide-react";
import { Effect } from "effect";
import React, { useEffect, useRef, useState } from "react";
import type { KernelBootError } from "../../../core/errors.ts";
import { completeCopy, eraseCopy, offlineCopy, type OfflineCopy } from "../../../core/offline-image.ts";
import { appRuntime, useVm, VmService } from "../../../core/runtime.ts";
import type { VmApi } from "../../../core/vm-service.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { Button, ConfirmButton, formatBytes, Note, Progress, Row, Section, SelectRow, ToggleRow } from "./kit.tsx";
import { reboot } from "./use-boot.ts";
import { updateConfig, useConfig } from "./use-config.ts";

/** Run a disk operation; a failure is told, never lost. */
const act = async <A,>(what: string, f: (vm: VmApi) => Effect.Effect<A, KernelBootError | { readonly message?: string; readonly _tag: string }>): Promise<A | null> => {
  const r = await appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, f)));
  if (r._tag === "Right") return r.right;
  wmStore.pushToast(what, r.left.message ?? r.left._tag, "error");
  return null;
};

interface Usage {
  /** This site's use of the browser, and what it may take. */
  readonly used: number;
  readonly quota: number;
  readonly persisted: boolean;
  /** The machine's disk, from inside. */
  readonly disk: { readonly used: number; readonly total: number } | null;
}

async function readUsage(running: boolean): Promise<Usage> {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
  let disk: Usage["disk"] = null;
  if (running) {
    const r = await appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (v) => v.execShell(`df -Pk "$HOME" | awk 'NR == 2 { print $3, $4 }'`))));
    const m = r._tag === "Right" ? /^(\d+) (\d+)/.exec(r.right.stdout) : null;
    if (m) disk = { used: Number(m[1]) * 1024, total: (Number(m[1]) + Number(m[2])) * 1024 };
  }
  return { used: est?.usage ?? 0, quota: est?.quota ?? 0, persisted, disk };
}

/** Disk jobs stop the machine; one that was refused left it running. */
const restartIfStopped = () =>
  appRuntime.runPromise(Effect.map(VmService, (v) => v.getHandle() === null)).then((stopped) => (stopped ? reboot() : undefined));

const BACKEND = { opfs: "Rapide (fichiers privés du navigateur)", idb: "Classique (IndexedDB)", memory: "En mémoire, perdu à la fermeture" } as const;

/** The copy of Linux on this device: what was read stays, the rest on request. */
const OfflineRow: React.FC<{ distro: string; onChange: () => void }> = ({ distro, onChange }) => {
  const [copy, setCopy] = useState<OfflineCopy | null>(null);
  const [run, setRun] = useState<AbortController | null>(null);
  const refresh = () => void offlineCopy(distro).then(setCopy);
  useEffect(refresh, [distro]);
  // Leaving the section stops the download; what came is kept.
  useEffect(() => () => run?.abort(), [run]);

  const start = async () => {
    const c = new AbortController();
    setRun(c);
    try {
      await completeCopy(distro, setCopy, c.signal);
      wmStore.pushToast("Linux est sur cet appareil", "La machine démarre maintenant sans connexion, avec tous ses outils.", "success");
    } catch (e) {
      if (!c.signal.aborted) wmStore.pushToast("Téléchargement interrompu", e instanceof Error ? e.message : String(e), "error");
    }
    setRun(null);
    refresh();
    onChange();
  };

  if (!copy) return <Row label="Copie de Linux" hint="Elle se remplit au premier démarrage de la machine." />;
  const done = copy.have >= copy.total;
  return (
    <>
      <Row
        label="Copie de Linux"
        hint={
          done
            ? `Complète : ${formatBytes(copy.total)}. Tous les outils marchent sans connexion.`
            : `${formatBytes(copy.have)} sur ${formatBytes(copy.total)}. Ce que vous avez déjà utilisé marche sans connexion ; téléchargez le reste pour tout avoir.`
        }
      >
        {run ? (
          <Button onClick={() => run.abort()}>Arrêter</Button>
        ) : done ? (
          <ConfirmButton
            icon={Trash2}
            confirm="Supprimer la copie"
            question="Vos fichiers restent. Linux sera de nouveau téléchargé au besoin."
            onConfirm={() => void eraseCopy().then(() => { refresh(); onChange(); })}
          >
            Libérer la place
          </ConfirmButton>
        ) : (
          <Button icon={CloudDownload} onClick={() => void start()}>
            Tout télécharger
          </Button>
        )}
      </Row>
      {run ? (
        <div role="status" style={{ padding: "4px 0 12px" }}>
          <Progress percent={(copy.have / copy.total) * 100} label="Téléchargement de Linux" />
          <p className="uk-muted uk-small" style={{ marginTop: 5 }}>Gardez cette page ouverte. Si vous arrêtez, ce qui est arrivé est gardé.</p>
        </div>
      ) : null}
    </>
  );
};

export const StorageSection: React.FC = () => {
  const cfg = useConfig();
  const phase = useVm((s) => s.phase);
  const backend = useVm((s) => s.diskBackend);
  const canMigrate = useVm((s) => s.canMigrateDisk);
  const running = phase === "running";
  const [usage, setUsage] = useState<Usage | null>(null);
  const [moving, setMoving] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const refresh = () => void readUsage(running).then(setUsage);
  useEffect(refresh, [running]);

  const exportDisk = async () => {
    setBusy("export");
    const image = await act("Sauvegarde impossible", (v) => v.exportDataDiskImage());
    setBusy(null);
    if (!image) return;
    const url = URL.createObjectURL(image);
    const a = document.createElement("a");
    a.href = url;
    a.download = `unkernelos-${new Date().toISOString().slice(0, 10)}.kwsparse`;
    a.click();
    // The download has started once the click returns; the URL may go a moment later.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    wmStore.pushToast("Disque sauvegardé", `${a.download}, ${formatBytes(image.size)}`, "success");
  };

  const migrate = async () => {
    setMoving({ done: 0, total: 0 });
    const ok = await act("Déplacement interrompu : votre disque est resté où il était", (v) => Effect.as(v.migrateDisk(setMoving), true));
    setMoving(null);
    if (ok) wmStore.pushToast("Disque déplacé", "La machine redémarre sur le stockage rapide.", "success");
    // The machine was stopped for the copy: start it again on the disk it had.
    else await restartIfStopped();
    refresh();
  };

  return (
    <>
      <Section title="Disque de la machine" intro="Vos fichiers, vos projets et tout ce que vous installez. Il est gardé dans ce navigateur, sur cet appareil.">
        {usage?.disk ? (
          <Row label="Occupation" stack>
            <div style={{ width: "100%" }}>
              <Progress percent={(usage.disk.used / usage.disk.total) * 100} label="Occupation du disque" />
              <p className="uk-muted uk-small uk-num" style={{ marginTop: 5 }}>
                {formatBytes(usage.disk.used)} utilisés sur {formatBytes(usage.disk.total)}
              </p>
            </div>
          </Row>
        ) : null}
        {usage?.quota ? (
          <Row
            label="Dans le navigateur"
            hint={
              usage.persisted
                ? `Ce site occupe ${formatBytes(usage.used)} ; le navigateur lui en accorde jusqu’à ${formatBytes(usage.quota)}. Il ne l’effacera pas de lui-même.`
                : `Ce site occupe ${formatBytes(usage.used)} ; le navigateur lui en accorde jusqu’à ${formatBytes(usage.quota)}. Si la place manque, il pourrait effacer votre disque.`
            }
          >
            {usage.persisted ? (
              <span className="uk-ok">Protégé</span>
            ) : (
              <Button
                onClick={async () => {
                  const ok = await navigator.storage?.persist?.().catch(() => false);
                  if (!ok) wmStore.pushToast("Protection refusée", "Ajoutez unkernelOS à vos favoris ou installez-la comme application, puis réessayez.", "warn");
                  refresh();
                }}
              >
                Protéger
              </Button>
            )}
          </Row>
        ) : null}
        <Row label="Type de stockage" hint={backend ? BACKEND[backend] : "Connu au démarrage de la machine."}>
          {canMigrate && !moving ? (
            <ConfirmButton
              icon={Zap}
              kind="primary"
              confirm="Déplacer et redémarrer"
              question="La machine s’arrête, son disque est copié vers le stockage rapide, puis elle redémarre. L’original n’est effacé qu’après une copie complète. Les programmes ouverts se fermeront."
              onConfirm={() => void migrate()}
            >
              Passer au stockage rapide
            </ConfirmButton>
          ) : null}
        </Row>
        {moving ? (
          <div role="status" style={{ padding: "4px 0 12px" }}>
            <Progress percent={moving.total ? (moving.done / moving.total) * 100 : 0} label="Déplacement du disque" />
            <p className="uk-muted uk-small uk-num" style={{ marginTop: 5 }}>
              {moving.total ? `${formatBytes(moving.done)} sur ${formatBytes(moving.total)}. ` : "Préparation. "}Gardez cette page ouverte.
            </p>
          </div>
        ) : null}
        <SelectRow
          label="Taille maximale"
          hint="Le disque ne prend que la place de ce qu’il contient. Il peut grandir, pas rétrécir."
          value={cfg.dataSizeGiB}
          options={[...new Set([4, 8, 16, 32, 64, 128, 256, cfg.dataSizeGiB])]
            .sort((a, b) => a - b)
            .filter((n) => n >= cfg.dataSizeGiB)
            .map((n) => ({ value: n, label: `${n} Go` }))}
          onChange={(dataSizeGiB) => updateConfig({ dataSizeGiB })}
        />
        <ToggleRow
          label="Garder le disque"
          hint="Éteint, la machine démarre à neuf à chaque fois et rien n’est gardé. Le disque actuel n’est pas effacé."
          checked={cfg.dataDisk}
          onChange={(dataDisk) => updateConfig({ dataDisk })}
        />
      </Section>

      {cfg.distro !== "none" ? (
        <Section title="Sans connexion" intro="Linux démarre et travaille sur votre appareil. L’IA, GitHub et l’installation d’applications demandent toujours Internet.">
          <OfflineRow distro={cfg.distro} onChange={refresh} />
        </Section>
      ) : null}

      <Section title="Pause et reprise">
        <ToggleRow
          label="Reprendre là où vous en étiez"
          hint="Une machine mise en pause est gardée quand vous fermez la page, et reprise à l’ouverture suivante."
          checked={cfg.instantResume}
          onChange={(instantResume) => updateConfig({ instantResume })}
        />
        <Row label="Machine" hint={phase === "suspended" ? "En pause : elle ne consomme plus rien." : running ? "En marche." : "Arrêtée ou en train de démarrer."}>
          {phase === "suspended" ? (
            <Button icon={Play} onClick={() => void act("Reprise impossible", (v) => v.resume())}>
              Reprendre
            </Button>
          ) : (
            <Button icon={Pause} disabled={!running} onClick={() => void act("Pause impossible", (v) => v.suspend())}>
              Mettre en pause
            </Button>
          )}
        </Row>
      </Section>

      <Section title="Sauvegarde" intro="Le disque entier dans un fichier, pour le garder ailleurs ou le passer sur un autre appareil. Il peut contenir vos clés : gardez-le pour vous.">
        <Row label="Télécharger une sauvegarde">
          <Button icon={Download} busy={busy === "export"} disabled={busy !== null || moving !== null} onClick={() => void exportDisk()}>
            Sauvegarder
          </Button>
        </Row>
        <Row label="Restaurer une sauvegarde" hint="Remplace tout le disque actuel." stack={file !== null}>
          <input ref={picker} type="file" accept=".kwsparse" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {file ? (
            <Note tone="warn">
              <strong>Remplacer le disque par « {file.name} » ?</strong>
              <p>Tout ce que la machine contient aujourd’hui sera perdu. Faites d’abord une sauvegarde si vous y tenez.</p>
              <div className="uk-actions">
                <Button
                  disabled={busy !== null}
                  onClick={() => {
                    setFile(null);
                    if (picker.current) picker.current.value = "";
                  }}
                >
                  Annuler
                </Button>
                <Button
                  kind="danger"
                  busy={busy === "import"}
                  onClick={async () => {
                    setBusy("import");
                    const done = await file.arrayBuffer().then((b) => act("Restauration impossible", (v) => v.importDataDiskImage(new Uint8Array(b))));
                    setBusy(null);
                    setFile(null);
                    if (picker.current) picker.current.value = "";
                    if (done) wmStore.pushToast("Disque restauré", "La machine redémarre dessus.", "success");
                    await restartIfStopped();
                    refresh();
                  }}
                >
                  Remplacer et redémarrer
                </Button>
              </div>
            </Note>
          ) : (
            <Button icon={Upload} disabled={busy !== null || moving !== null} onClick={() => picker.current?.click()}>
              Choisir un fichier
            </Button>
          )}
        </Row>
      </Section>

      <Section title="Repartir de zéro">
        <Row label="Effacer le disque de la machine" hint="Supprime vos fichiers, vos projets et toutes les applications installées. Vos réglages et vos comptes restent dans le navigateur." stack>
          <ConfirmButton
            icon={Trash2}
            kind="danger"
            confirm="Tout effacer"
            question={
              <>
                <strong>Effacer tout le disque ?</strong> {usage?.disk ? `${formatBytes(usage.disk.used)} seront perdus. ` : ""}Rien ne permet de revenir en arrière.
              </>
            }
            onConfirm={async () => {
              const ok = await act("Effacement impossible", (v) => Effect.as(v.resetDataDiskStorage(), true));
              if (ok) wmStore.pushToast("Disque effacé", "La machine redémarre à neuf.", "info");
              await restartIfStopped();
              refresh();
            }}
          >
            Effacer le disque
          </ConfirmButton>
        </Row>
        <Row label="Redémarrer la machine" hint="Ferme les programmes en cours. Vos fichiers restent.">
          <Button icon={RotateCcw} disabled={phase === "booting" || moving !== null} onClick={() => void reboot()}>
            Redémarrer
          </Button>
        </Row>
      </Section>
    </>
  );
};
