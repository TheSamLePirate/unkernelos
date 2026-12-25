import { MonitorPlay } from "lucide-react";
import React from "react";
import { useVm } from "../../../core/runtime.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { Button, Row, Section, Segmented, SelectRow, ToggleRow } from "./kit.tsx";
import { updateConfig, useConfig } from "./use-config.ts";

const SIZES = [
  [640, 480],
  [800, 600],
  [1024, 640],
  [1280, 720],
] as const;

export const GraphicsSection: React.FC = () => {
  const cfg = useConfig();
  const webgpu = useVm((s) => s.webgpuAvailable);
  const gl = useVm((s) => s.glStatus);
  const vk = useVm((s) => s.vkState);
  const va = useVm((s) => s.vaStatus);
  const debian = cfg.distro === "debian";
  const size = `${cfg.displayWidth}x${cfg.displayHeight}`;
  const video = typeof self !== "undefined" && "VideoDecoder" in self;
  return (
    <>
      <Section title="Accélération" intro="Les programmes Linux utilisent la carte graphique de cet appareil.">
        <ToggleRow label="Fenêtres Linux sur le bureau" hint="Firefox, Doom et les autres s’ouvrent dans leur propre fenêtre." checked={cfg.wayland} disabled={!debian} onChange={(wayland) => updateConfig({ wayland })} />
        <ToggleRow label="Carte graphique virtuelle" hint="Nécessaire à OpenGL et à la vidéo accélérée." checked={cfg.gpu} disabled={!debian} onChange={(gpu) => updateConfig({ gpu })} />
        <ToggleRow label="OpenGL" hint="Pour les jeux et les logiciels de dessin." checked={cfg.gl} disabled={!debian} onChange={(v) => updateConfig({ gl: v })} />
        <ToggleRow
          label="Vulkan"
          hint={webgpu ? "Pour Zed et les modèles d’IA locaux. Passe par WebGPU." : "Ce navigateur n’a pas WebGPU, qu’il faut pour Vulkan."}
          checked={cfg.vulkan && webgpu}
          disabled={!debian || !webgpu}
          onChange={(vulkan) => updateConfig({ vulkan })}
        />
        <ToggleRow
          label="Vidéo accélérée"
          hint={video ? "Votre navigateur décode les vidéos à la place de la machine." : "Ce navigateur n’a pas WebCodecs."}
          checked={cfg.videoAccel && video}
          disabled={!debian || !video || !cfg.gpu}
          onChange={(videoAccel) => updateConfig({ videoAccel })}
        />
        <Row
          label="État"
          hint={`Chacun se charge à son premier usage. OpenGL : ${gl ? "en service" : "pas encore utilisé"}. Vulkan : ${vk === null || vk === "idle" ? "pas encore utilisé" : vk === "ready" ? "en service" : vk}. Vidéo : ${va ? "en service" : "pas encore utilisée"}.`}
        />
      </Section>

      <Section title="Son">
        <ToggleRow label="Son de la machine" checked={cfg.sound} onChange={(sound) => updateConfig({ sound })} />
      </Section>

      <Section title="Écran virtuel" intro="Pour les programmes qui dessinent en plein écran, sans fenêtre.">
        <ToggleRow label="Brancher un écran à la machine" checked={cfg.display} onChange={(display) => updateConfig({ display })} />
        <SelectRow
          label="Définition"
          value={size}
          disabled={!cfg.display}
          options={[
            ...SIZES.map(([w, h]) => ({ value: `${w}x${h}`, label: `${w} × ${h}` })),
            ...(SIZES.some(([w, h]) => `${w}x${h}` === size) ? [] : [{ value: size, label: size.replace("x", " × ") }]),
          ]}
          onChange={(v) => {
            const [w, h] = v.split("x").map(Number);
            updateConfig({ displayWidth: w!, displayHeight: h! });
          }}
        />
        <Row label="Agrandissement" hint="Quand la fenêtre est plus grande que l’écran virtuel." wide>
          <Segmented
            label="Agrandissement"
            value={cfg.fbScaling}
            options={[
              { value: "crisp", label: "Net" },
              { value: "smooth", label: "Lissé" },
              { value: "crt", label: "Vieil écran" },
            ]}
            onChange={(fbScaling) => updateConfig({ fbScaling })}
          />
        </Row>
        <Row label="Voir l’écran">
          <Button icon={MonitorPlay} disabled={!cfg.display} onClick={() => wmStore.openApp("screen")}>
            Ouvrir
          </Button>
        </Row>
      </Section>

      <Section title="Dépannage" intro="À ne changer que si un programme s’affiche mal.">
        <ToggleRow label="Charger OpenGL dès le démarrage" hint="Le premier programme 3D s’ouvre plus vite, la machine démarre moins vite." checked={cfg.glEager} onChange={(glEager) => updateConfig({ glEager })} />
        <ToggleRow label="Attendre chaque image" hint="Plus sûr et plus lent." checked={cfg.glStrictWaits} onChange={(glStrictWaits) => updateConfig({ glStrictWaits })} />
        <ToggleRow label="Écran virtuel dessiné par WebGPU" checked={cfg.webgpuFb0 && webgpu} disabled={!webgpu} onChange={(webgpuFb0) => updateConfig({ webgpuFb0 })} />
      </Section>
    </>
  );
};
