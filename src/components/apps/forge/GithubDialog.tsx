import { Effect } from "effect";
import { LogOut } from "lucide-react";
import React from "react";
import { INITIAL_GITHUB_AUTH } from "../../../core/github-auth-service.ts";
import { appRuntime, GithubAuthService, useSubscriptionRef } from "../../../core/runtime.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { ConnectGithub } from "./Connect.tsx";
import { Sheet } from "./Sheet.tsx";
import "./forge.css";

/** The GitHub account, over the whole desktop: the same steps as in Forge. */
export default function GithubDialog() {
  const auth = useSubscriptionRef(Effect.map(GithubAuthService, (s) => s.stateRef), INITIAL_GITHUB_AUTH);
  const run = (f: (s: typeof GithubAuthService.Service) => Effect.Effect<unknown>) => void appRuntime.runPromise(Effect.flatMap(GithubAuthService, f));
  const close = () => {
    if (auth.status === "requesting" || auth.status === "awaiting_user") run((s) => s.cancelDeviceFlow());
    wmStore.setGithubModal(false);
  };
  const user = auth.status === "authenticated" ? auth.user : null;
  return (
    <div className="fg fg-over">
      <Sheet title={user ? "Compte GitHub" : "Connectez GitHub"} onClose={close}>
        {user ? (
          <div className="fg-connect">
            <p>Vous êtes connecté en tant que <strong>{user.login}</strong>. Vos apps sont publiées sur ce compte.</p>
            <button className="hz-btn" onClick={() => run((s) => s.signOut())}><LogOut size={15} />Se déconnecter</button>
          </div>
        ) : (
          <ConnectGithub onDone={() => wmStore.setGithubModal(false)} />
        )}
      </Sheet>
    </div>
  );
}
