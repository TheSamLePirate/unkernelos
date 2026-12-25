import React from "react";
import ReactDOM from "react-dom/client";
import { Desktop } from "./components/Desktop.tsx";
import { keepApps, keepTools, onPieceMissed } from "./core/offline-image.ts";
import { pwaStore } from "./core/pwa-service.ts";
import { goHome, movedTo } from "./core/site.ts";
import { wmStore } from "./wm/wm-store.ts";
import "./fonts.css";
import "./index.css";
import { bootstrapCompanion } from "./core/companion-config.ts";
import { startCompanionBridge } from "./core/companion-bridge.ts";

if (await goHome()) await new Promise(() => {});

// Shared memory (several processors, the kernel in workers) needs an isolated
// page. Where the host does not send the headers the worker does, after a reload.
const registering = pwaStore.registerServiceWorker();
if (!self.crossOriginIsolated && (await registering)) await new Promise(() => {});

// A tab left open while a new version was deployed: the files of apps it has
// not opened yet are gone from the server.
window.addEventListener("vite:preloadError", () => {
  if (!navigator.onLine) {
    wmStore.pushToast(
      "Cette app n’est pas encore sur cet appareil",
      "Reconnectez-vous à Internet, puis rechargez la page : elle marchera ensuite sans connexion.",
      "warn",
    );
    return;
  }
  wmStore.pushToast(
    "unkernelOS a été mis à jour",
    "Rechargez la page pour ouvrir cette app. Vos fichiers restent en place.",
    "info",
    { label: "Recharger", run: () => window.location.reload() },
  );
});

try {
  await bootstrapCompanion();
} catch (error) {
  const root = document.getElementById("root")!;
  root.style.cssText =
    "padding:48px;color:#e4eaf3;background:#101824;min-height:100vh;font:16px system-ui";
  root.textContent = `Companion indisponible. Rouvrez l’app native unkernelOS Companion puis rechargez cette page. ${error instanceof Error ? error.message : String(error)}`;
  throw error;
}
const stopCompanion = startCompanionBridge();
if (import.meta.hot) import.meta.hot.dispose(stopCompanion);

if (import.meta.env.DEV) void import("./core/dev-hooks.ts");

onPieceMissed(() =>
  wmStore.pushToast(
    "Une partie de Linux manque sur cet appareil",
    "Certains outils demandent Internet. Une fois connecté, téléchargez tout Linux dans Réglages > Stockage pour travailler sans réseau.",
    "warn",
    { label: "Ouvrir", run: () => wmStore.openApp("settings", { tab: "storage" }) },
  ),
);

if (movedTo) {
  setTimeout(() =>
    wmStore.pushToast(
      "unkernelOS a une nouvelle adresse",
      `${movedTo}. Vos fichiers restent ici : sauvegardez-les, puis restaurez-les là-bas.`,
      "info",
      { label: "Comment faire", run: () => window.open("https://github.com/TheSamLePirate/unkernelos/blob/main/docs/linux.md#changer-dadresse", "_blank", "noopener") },
    ), 4000);
}

// Once the machine has started, the apps not opened yet come quietly: they
// open at once afterwards, and without a connection.
const link = (navigator as { connection?: { saveData?: boolean; type?: string } }).connection;
if (!link?.saveData) {
  setTimeout(() => {
    void keepApps(false).catch(() => {});
    // About 130 MB: not on a mobile plan.
    if (link?.type !== "cellular") keepTools("debian");
  }, 12_000);
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Desktop />
  </React.StrictMode>,
);
