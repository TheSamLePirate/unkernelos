import { Bluetooth, Cable, Plus, Unplug, Usb, type LucideIcon } from "lucide-react";
import React, { useEffect, useState } from "react";
import { hostDevices, useHostDevices, type DeviceKind, type KindState } from "../../../core/devices.ts";
import { useVm } from "../../../core/runtime.ts";
import { Button, Note, Row, Section, ToggleRow } from "./kit.tsx";
import { updateConfig, useConfig } from "./use-config.ts";

const KINDS: readonly { readonly kind: DeviceKind; readonly icon: LucideIcon; readonly title: string; readonly intro: string; readonly add: string; readonly none: string }[] = [
  {
    kind: "serial",
    icon: Cable,
    title: "Ports série",
    intro: "Cartes Arduino, ESP32, Raspberry Pi Pico, routeurs. La machine les voit comme /dev/ttyACM0, /dev/ttyACM1…",
    add: "Connecter un port",
    none: "Aucun port connecté.",
  },
  { kind: "usb", icon: Usb, title: "USB", intro: "Un appareil USB branché à cet ordinateur, passé à la machine : « lsusb » le montre.", add: "Connecter un appareil", none: "Aucun appareil connecté." },
  {
    kind: "bluetooth",
    icon: Bluetooth,
    title: "Bluetooth",
    intro: "Capteurs et objets Bluetooth Low Energy. La machine les trouve avec bluetoothctl.",
    add: "Ajouter un appareil",
    none: "Aucun appareil ajouté.",
  },
];

const Kind: React.FC<(typeof KINDS)[number] & { state: KindState; enabled: boolean; off: boolean }> = ({ kind, icon: Icon, title, intro, add, none, state, enabled, off }) => {
  const phase = useVm((s) => s.phase);
  const why = state.blocker ?? (!enabled ? null : off ? "Le Bluetooth de cet ordinateur est éteint ou absent." : !state.ready && phase === "running" ? "Redémarrez la machine pour l’utiliser." : null);
  return (
    <Section title={title} intro={intro}>
      {state.devices.map((d) => (
        <Row
          key={d.key}
          label={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Icon size={15} aria-hidden /> {d.name}
            </span>
          }
          hint={
            <>
              <span className="uk-mono">{d.where}</span>
              {d.inUse ? <span className="uk-ok"> · utilisé en ce moment</span> : null}
              {d.problem ? <span className="uk-warn"> · {d.problem}</span> : null}
            </>
          }
        >
          <Button icon={Unplug} onClick={() => void hostDevices.disconnect(d)}>
            Détacher
          </Button>
        </Row>
      ))}
      <Row label={state.devices.length ? "Un autre" : none} hint={why ?? (phase !== "running" ? "La machine doit être en marche." : "Le navigateur vous demande lequel, et s’en souvient.")}>
        {state.blocker ? null : (
          <Button icon={Plus} disabled={!enabled || !state.ready || phase !== "running"} onClick={() => void hostDevices.connect(kind)}>
            {add}
          </Button>
        )}
      </Row>
    </Section>
  );
};

type Permission = PermissionState | "unknown";
const usePermission = (name: "camera" | "microphone"): Permission => {
  const [state, setState] = useState<Permission>("unknown");
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let gone = false;
    const update = () => status && setState(status.state);
    void navigator.permissions
      ?.query({ name: name as PermissionName })
      .then((s) => {
        if (gone) return;
        status = s;
        s.addEventListener("change", update);
        update();
      })
      .catch(() => {});
    return () => {
      gone = true;
      status?.removeEventListener("change", update);
    };
  }, [name]);
  return state;
};
const permissionHint = (p: Permission, what: string): string =>
  p === "denied"
    ? `Bloqué par le navigateur pour ce site : autorisez-le depuis l’icône à gauche de l’adresse.`
    : p === "granted"
      ? `Autorisé. ${what}`
      : `Le navigateur demandera votre accord la première fois. ${what}`;

export const DevicesSection: React.FC = () => {
  const cfg = useConfig();
  const devices = useHostDevices();
  const camera = usePermission("camera");
  const microphone = usePermission("microphone");
  const media = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  return (
    <>
      <Section title="Caméra et micro" intro="Allumés seulement pendant qu’un programme de la machine s’en sert.">
        {!media ? <Note tone="warn">Ce navigateur ne donne pas accès à la caméra ni au micro sur cette page. Il faut l’ouvrir en https.</Note> : null}
        <ToggleRow label="Caméra" hint={permissionHint(camera, "Elle est /dev/video0 dans la machine.")} checked={cfg.camera} disabled={!media} onChange={(v) => updateConfig({ camera: v })} />
        <ToggleRow
          label="Micro"
          hint={cfg.sound ? permissionHint(microphone, "Les programmes l’enregistrent par ALSA.") : "Demande le son, éteint dans Graphismes."}
          checked={cfg.microphone && cfg.sound}
          disabled={!media || !cfg.sound}
          onChange={(v) => updateConfig({ microphone: v })}
        />
      </Section>
      <Section title="Appareils branchés">
        <ToggleRow
          label="Permettre les appareils de cet ordinateur"
          hint="Rien n’est partagé sans que vous l’ayez choisi, un par un."
          checked={cfg.hostDevices}
          onChange={(v) => updateConfig({ hostDevices: v })}
        />
      </Section>
      {KINDS.map((k) => (
        <Kind key={k.kind} {...k} state={devices[k.kind]} enabled={cfg.hostDevices} off={k.kind === "bluetooth" && devices.bluetoothOff} />
      ))}
    </>
  );
};
