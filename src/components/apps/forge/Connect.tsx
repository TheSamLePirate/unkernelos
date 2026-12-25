import { Effect } from "effect";
import { ArrowUpRight, Check, Copy, LoaderCircle } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { GITHUB_PAT_CREATE_URL, INITIAL_GITHUB_AUTH } from "../../../core/github-auth-service.ts";
import { appRuntime, GithubAuthService, useSubscriptionRef } from "../../../core/runtime.ts";
import { copyText } from "./keys.ts";

export const ConnectGithub: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const auth = useSubscriptionRef(Effect.map(GithubAuthService, (s) => s.stateRef), INITIAL_GITHUB_AUTH);
  const [token, setToken] = useState("");
  const [byToken, setByToken] = useState(false);
  const [copied, setCopied] = useState(false);
  const run = (f: (s: typeof GithubAuthService.Service) => Effect.Effect<unknown>) => void appRuntime.runPromise(Effect.flatMap(GithubAuthService, f));
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (auth.status === "authenticated") done.current();
  }, [auth.status]);
  const waiting = auth.status === "requesting" || auth.status === "verifying";

  return (
    <div className="fg-connect">
      {auth.userCode ? (
        <>
          <p>Tapez ce code sur GitHub pour autoriser unkernelOS :</p>
          <button className="fg-code" onClick={() => void copyText(auth.userCode!).then(setCopied)} aria-label={`Copier le code ${auth.userCode}`}>
            {auth.userCode}{copied ? <Check size={18} /> : <Copy size={18} />}
          </button>
          <a className="hz-btn hz-btn-primary" href={auth.verificationUri} target="_blank" rel="noreferrer">Ouvrir GitHub <ArrowUpRight size={15} /></a>
          <p className="fg-wait"><LoaderCircle className="fg-spin" size={14} /> En attente de votre accord</p>
        </>
      ) : byToken ? (
        <form onSubmit={(e) => { e.preventDefault(); run((s) => s.connectWithToken(token)); }}>
          <p><a href={GITHUB_PAT_CREATE_URL} target="_blank" rel="noreferrer">Créez un jeton sur GitHub <ArrowUpRight size={14} /></a>, les bons droits sont déjà cochés. Puis collez-le ici.</p>
          <div className="fg-field">
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="ghp_…" aria-label="Jeton GitHub" autoComplete="off" autoFocus />
            <button className="hz-btn hz-btn-primary" disabled={waiting || !token.trim()}>{waiting && <LoaderCircle className="fg-spin" size={16} />}Connecter</button>
          </div>
        </form>
      ) : (
        <>
          <p>GitHub garde votre code et héberge votre site, gratuitement.</p>
          <button className="hz-btn hz-btn-primary" disabled={waiting} onClick={() => run((s) => s.startDeviceFlow())}>
            {waiting ? <><LoaderCircle className="fg-spin" size={16} />Demande d'un code</> : "Se connecter à GitHub"}
          </button>
        </>
      )}
      {auth.status === "error" && <p className="fg-error" role="alert">{auth.error}</p>}
      <div className="fg-links">
        <button className="fg-link" onClick={() => { run((s) => s.cancelDeviceFlow()); setByToken(!byToken); }}>{byToken ? "Utiliser un code" : "J'ai déjà un jeton d'accès"}</button>
        <a href="https://github.com/signup" target="_blank" rel="noreferrer">Créer un compte GitHub</a>
      </div>
    </div>
  );
};
