/** The saved settings and accounts, as React values, and how to change them. */
import { Effect } from "effect";
import { appRuntime, SettingsService, useSubscriptionRef } from "../../../core/runtime.ts";
import { DEFAULT_CREDENTIALS, DEFAULT_UNKERNEL_CONFIG, type CredentialsConfig, type UnkernelConfig } from "../../../core/schema.ts";

const configRef = Effect.map(SettingsService, (s) => s.configRef);
const credsRef = Effect.map(SettingsService, (s) => s.credsRef);

export const useConfig = (): UnkernelConfig => useSubscriptionRef(configRef, DEFAULT_UNKERNEL_CONFIG);
export const useCredentials = (): CredentialsConfig => useSubscriptionRef(credsRef, DEFAULT_CREDENTIALS);

export const updateConfig = (patch: Partial<UnkernelConfig>): void => {
  appRuntime.runFork(Effect.flatMap(SettingsService, (s) => s.updateConfig(patch)));
};
export const updateCredentials = (patch: Partial<CredentialsConfig>): Promise<CredentialsConfig> =>
  appRuntime.runPromise(Effect.flatMap(SettingsService, (s) => s.updateCredentials(patch)));
