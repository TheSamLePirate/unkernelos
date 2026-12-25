import { newApp } from "./apps/forge/launch.ts";
import { AppWindow, FolderOpen, Hammer, LayoutGrid, Lock, Minus, Palette, Plus, Terminal, X } from "lucide-react";
import React from "react";
import { useWm, wmStore, type WorkspaceId } from "../wm/wm-store.ts";
import { ActionMenu } from "./horizon/ActionMenu.tsx";
import { appMeta } from "./horizon/app-meta.tsx";

const close = (): void => wmStore.setContextMenu(null);

export const ContextMenu: React.FC = () => {
  const { contextMenu: menu, windows } = useWm();
  if (!menu) return null;
  const app = menu.kind === "dock" ? menu.appId : undefined;
  if (!app)
    return (
      <ActionMenu
        label="Bureau"
        at={menu}
        close={close}
        actions={[
          { icon: Hammer, label: "Créer une app", run: () => void newApp() },
          { icon: Terminal, label: "Nouveau terminal", run: () => wmStore.openApp("terminal", undefined, true) },
          { icon: FolderOpen, label: "Ouvrir les fichiers", run: () => wmStore.openApp("explorer") },
          { icon: LayoutGrid, label: "Voir toutes les fenêtres", keys: "⌘E", run: () => wmStore.toggleMissionControl() },
          { icon: Minus, label: "Afficher le bureau", run: () => wmStore.minimizeAllInWorkspace() },
          { icon: Palette, label: "Changer l’apparence", run: () => wmStore.openApp("settings", { tab: "appearance" }) },
          { icon: Lock, label: "Masquer l’écran", keys: "⌘⇧L", run: () => wmStore.setLocked(true) },
        ]}
      />
    );
  const mine = windows.filter((w) => w.appId === app);
  const first = mine[0];
  return (
    <ActionMenu
      label={appMeta(app).name}
      at={menu}
      close={close}
      actions={[
        { icon: AppWindow, label: "Ouvrir", run: () => wmStore.openApp(app) },
        { icon: Plus, label: "Nouvelle fenêtre", run: () => wmStore.openApp(app, undefined, true) },
        ...(first
          ? ([1, 2, 3, 4] as WorkspaceId[])
              .filter((n) => n !== first.workspace)
              .map((n) => ({ icon: LayoutGrid, label: `Déplacer vers le bureau ${n}`, run: () => wmStore.moveWindowToWorkspace(first.id, n) }))
          : []),
        first && { icon: X, danger: true, label: mine.length > 1 ? `Fermer les ${mine.length} fenêtres` : "Fermer", run: () => wmStore.closeAppWindows(app) },
      ]}
    />
  );
};
