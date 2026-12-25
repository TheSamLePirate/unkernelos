import { Effect } from "effect";
import { appRuntime, VmService } from "../runtime.ts";

const PATH_PROLOGUE = `export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"\n[ -r "$HOME/.unkernelos_env" ] && eval "$(grep '^export npm_config' "$HOME/.unkernelos_env")"\n`;

/** Runs a script in the machine, as the person. Never throws: a machine that is off answers -1. */
export async function guestShell(script: string, env: Record<string, string> = {}): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const res = await appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (vm) => vm.execShell(`${PATH_PROLOGUE}${script}`, { env }))));
  if (res._tag === "Left") {
    const e = res.left;
    return { stdout: "", stderr: "stderr" in e ? e.stderr : "La machine Linux ne tourne pas.", exitCode: -1 };
  }
  return { stdout: res.right.stdout, stderr: res.right.stderr, exitCode: res.right.exitCode ?? -1 };
}
