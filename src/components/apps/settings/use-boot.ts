/** Which saved settings wait for a restart: compared with what the running machine started with. */
import { Effect, Stream, SubscriptionRef } from "effect";
import { useMemo, useSyncExternalStore } from "react";
import { pendingKeys, type MachineKey } from "../../../core/perf-profiles.ts";
import { appRuntime, SettingsService, useVm, VmService } from "../../../core/runtime.ts";
import type { UnkernelConfig } from "../../../core/schema.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { useConfig } from "./use-config.ts";

let booted: UnkernelConfig | null = null;
let bootId = -1;
let started = false;
const listeners = new Set<() => void>();

const start = () => {
  if (started) return;
  started = true;
  appRuntime.runFork(
    Effect.gen(function* () {
      const vm = yield* VmService;
      const settings = yield* SettingsService;
      yield* Stream.runForEach(vm.stateRef.changes, (s) =>
        Effect.gen(function* () {
          if (s.bootId === bootId || (s.phase !== "booting" && s.phase !== "running")) return;
          bootId = s.bootId;
          booted = yield* SubscriptionRef.get(settings.configRef);
          for (const fn of listeners) fn();
        }),
      );
    }),
  );
};

const useBooted = (): UnkernelConfig | null =>
  useSyncExternalStore(
    (fn) => {
      start();
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => booted,
  );

export const usePendingReboot = (): readonly MachineKey[] => {
  const saved = useConfig();
  const was = useBooted();
  const phase = useVm((s) => s.phase);
  return useMemo(() => (was && phase === "running" ? pendingKeys(was, saved) : []), [was, saved, phase]);
};

export const reboot = (): Promise<void> =>
  appRuntime.runPromise(
    Effect.flatMap(VmService, (v) => v.reboot()).pipe(
      Effect.catchAll((e) => Effect.sync(() => wmStore.pushToast("Redémarrage impossible", e.message, "error"))),
    ),
  );
