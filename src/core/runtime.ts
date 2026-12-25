import { Effect, Layer, ManagedRuntime, Stream, SubscriptionRef } from "effect";
import { useEffect, useRef, useState } from "react";
import { GuestFsLive, GuestFsService } from "./fs-service.ts";
import { GithubAuthLive, GithubAuthService } from "./github-auth-service.ts";
import { GitLive, GitService } from "./git-service.ts";
import { SettingsLive, SettingsService } from "./settings.ts";
import { ToolchainLive, ToolchainService } from "./toolchain-service.ts";
import { INITIAL_VM_STATE, VmLive, VmService, type OsEvent, type VmState } from "./vm-service.ts";

const VmLayer = VmLive.pipe(Layer.provide(SettingsLive));
const GuestFsLayer = GuestFsLive.pipe(Layer.provide(VmLayer));
const ToolchainLayer = ToolchainLive.pipe(Layer.provide(VmLayer));
const GitLayer = GitLive.pipe(Layer.provide(Layer.mergeAll(VmLayer, SettingsLive)));
const GithubAuthLayer = GithubAuthLive.pipe(Layer.provide(Layer.mergeAll(VmLayer, SettingsLive)));

export const AppLayer = Layer.mergeAll(
  SettingsLive,
  VmLayer,
  GuestFsLayer,
  ToolchainLayer,
  GitLayer,
  GithubAuthLayer
);

export type AppContext =
  | SettingsService
  | VmService
  | GuestFsService
  | ToolchainService
  | GitService
  | GithubAuthService;

export const appRuntime = ManagedRuntime.make(AppLayer);

/**
 * React hook subscribing reactively to an Effect SubscriptionRef.
 */
export function useSubscriptionRef<A>(
  getRef: Effect.Effect<SubscriptionRef.SubscriptionRef<A>, never, AppContext>,
  initial: A
): A {
  const [value, setValue] = useState<A>(initial);

  useEffect(() => {
    let cancelled = false;
    const fiber = appRuntime.runFork(
      Effect.gen(function* () {
        const ref = yield* getRef;
        const current = yield* SubscriptionRef.get(ref);
        if (!cancelled) setValue(current);
        yield* Stream.runForEach(ref.changes, (next) =>
          Effect.sync(() => {
            if (!cancelled) setValue(next);
          })
        );
      })
    );
    return () => {
      cancelled = true;
      appRuntime.runFork(fiber.interruptAsFork(fiber.id()));
    };
  }, []);

  return value;
}

const vmStateRef = Effect.map(VmService, (v) => v.stateRef);

/** The machine's state; re-renders on every change (once a second while it runs). */
export const useVmState = (): VmState => useSubscriptionRef(vmStateRef, INITIAL_VM_STATE);

/**
 * One value picked from the machine's state; re-renders only when it changes.
 * Pick primitives or values that keep their identity.
 */
export function useVm<T>(select: (s: VmState) => T): T {
  const pick = useRef(select);
  pick.current = select;
  const [value, setValue] = useState<T>(() => select(INITIAL_VM_STATE));
  useEffect(() => {
    let cancelled = false;
    const fiber = appRuntime.runFork(
      Effect.gen(function* () {
        const ref = yield* vmStateRef;
        yield* Stream.runForEach(ref.changes, (s) =>
          Effect.sync(() => {
            if (!cancelled) setValue(() => pick.current(s));
          })
        );
      })
    );
    return () => {
      cancelled = true;
      appRuntime.runFork(fiber.interruptAsFork(fiber.id()));
    };
  }, []);
  return value;
}

export function useOsEvents(handler: (ev: OsEvent) => void): void {
  useEffect(() => {
    let cancelled = false;
    const fiber = appRuntime.runFork(
      Effect.scoped(
        Effect.gen(function* () {
          const vm = yield* VmService;
          const stream = Stream.fromPubSub(vm.events);
          yield* Stream.runForEach(stream, (ev) =>
            Effect.sync(() => {
              if (!cancelled) handler(ev);
            })
          );
        })
      )
    );
    return () => {
      cancelled = true;
      appRuntime.runFork(fiber.interruptAsFork(fiber.id()));
    };
  }, [handler]);
}

export { SettingsService, VmService, GuestFsService, ToolchainService, GitService, GithubAuthService };
