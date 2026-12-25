/** Development only: lets browser tests drive the machine (`__os`). Never in a build. */
import { Effect, SubscriptionRef } from "effect";
import { wmStore } from "../wm/wm-store.ts";
import { appRuntime, GuestFsService, SettingsService, VmService } from "./runtime.ts";
import type { CredentialsConfig, UnkernelConfig } from "./schema.ts";
import type { VmApi, VmState } from "./vm-service.ts";

const vm = VmService;
const run = <A, E>(f: (v: VmApi) => Effect.Effect<A, E>): Promise<A> =>
  appRuntime.runPromise(Effect.flatMap(vm, f));

let latest: VmState | null = null;
void run((v) => SubscriptionRef.get(v.stateRef)).then((s) => {
  latest = s;
});
setInterval(() => void run((v) => SubscriptionRef.get(v.stateRef)).then((s) => { latest = s; }), 200);

Object.assign(globalThis, {
  __os: {
    state: () => latest,
    sh: (script: string) => run((v) => v.execShell(script)),
    put: (path: string, bytes: Uint8Array) => appRuntime.runPromise(Effect.flatMap(GuestFsService, (fs) => fs.writeFileBytes(path, bytes))),
    suspend: () => run((v) => v.suspend()),
    resume: () => run((v) => v.resume()),
    reboot: () => run((v) => v.reboot()),
    migrate: () => run((v) => v.migrateDisk()),
    config: (patch: Partial<UnkernelConfig>) =>
      appRuntime.runPromise(Effect.flatMap(SettingsService, (s) => s.updateConfig(patch))),
    creds: (patch: Partial<CredentialsConfig>) =>
      appRuntime.runPromise(
        Effect.gen(function* () {
          const creds = yield* (yield* SettingsService).updateCredentials(patch);
          yield* (yield* VmService).syncCredentials(creds);
        }),
      ),
    wm: wmStore,
  },
});
