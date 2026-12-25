/**
 * How the rest of the desktop reaches Forge. Its code loads on first use, so
 * the shell stays small.
 */
import { useEffect, useState } from "react";
import type { Project } from "../../../core/forge/forge-store.ts";
import { wmStore } from "../../../wm/wm-store.ts";

const store = () => import("../../../core/forge/forge-store.ts").then((m) => m.forgeStore);

/** Opens Forge and starts on an idea the person just sent. */
export async function startIdea(text: string): Promise<void> {
  const forge = await store();
  forge.propose(text, true);
  wmStore.openApp("forge");
}

/** Forge's first screen, whatever project it was on. */
export async function newApp(): Promise<void> {
  const forge = await store();
  forge.close();
  wmStore.openApp("forge");
}

export async function openProject(slug: string): Promise<void> {
  const forge = await store();
  wmStore.openApp("forge");
  await forge.open(slug);
}

/** The projects, last changed first; null until the machine has listed them. */
export function useForgeProjects(active: boolean): readonly Project[] | null {
  const [projects, setProjects] = useState<readonly Project[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let off: (() => void) | undefined;
    let gone = false;
    void store().then((forge) => {
      if (gone) return;
      const read = () => {
        const s = forge.getState();
        if (s.ready) setProjects(s.projects);
      };
      off = forge.subscribe(read);
      read();
    });
    return () => {
      gone = true;
      off?.();
    };
  }, [active]);
  return projects;
}
