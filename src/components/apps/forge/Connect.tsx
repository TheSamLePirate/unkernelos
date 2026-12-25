import { Effect } from "effect";
import { ArrowUpRight, Check, Copy, KeyRound, LoaderCircle } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { startClaudeLogin, type ClaudeLogin } from "../../../core/forge/claude-login.ts";
import { forgeStore } from "../../../core/forge/forge-store.ts";
import { GITHUB_PAT_CREATE_URL, INITIAL_GITHUB_AUTH } from "../../../core/github-auth-service.ts";
import { appRuntime, GithubAuthService, SettingsService, useSubscriptionRef, VmService } from "../../../core/runtime.ts";
import type { CredentialsConfig } from "../../../core/schema.ts";

export const saveCredentials = (patch: Partial<CredentialsConfig>) =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      const settings = yield* SettingsService;
      const vm = yield* VmService;
      const creds = yield* settings.updateCredentials(patch);
      yield* vm.syncCredentials(creds);
    }),
  );

export const copyText = (text: string) => navigator.clipboard.writeText(text).then(() => true, () => false);

interface KeyKind {
  readonly name: string;
  readonly field: "anthropicApiKey" | "openaiApiKey" | "geminiApiKey" | "openrouterApiKey";
  readonly page: string;
  readonly check: (key: string) => [string, HeadersInit];
}
const KEYS: readonly KeyKind[] = [
  {
    name: "Anthropic (Claude)", field: "anthropicApiKey", page: "https://platform.claude.com/settings/keys",
    check: (k) => ["https://api.anthropic.com/v1/models?limit=1", { "x-api-key": k, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }],
  },
  { name: "OpenAI", field: "openaiApiKey", page: "https://platform.openai.com/api-keys", check: (k) => ["https://api.openai.com/v1/models", { Authorization: `Bearer ${k}` }] },
  { name: "Google Gemini", field: "geminiApiKey", page: "https://aistudio.google.com/apikey", check: (k) => ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": k }] },
  { name: "OpenRouter", field: "openrouterApiKey", page: "https://openrouter.ai/settings/keys", check: (k) => ["https://openrouter.ai/api/v1/key", { Authorization: `Bearer ${k}` }] },
];

/** false only when the provider refuses the key: no answer is not a refusal. */
async function keyAccepted(kind: KeyKind, key: string): Promise<boolean> {
  try {
    const [url, headers] = kind.check(key);
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    return ![400, 401, 403].includes(res.status);
  } catch {
    return true;
  }
}

export const ConnectAi: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [way, setWay] = useState<"claude" | "key">("claude");
  const [login, setLogin] = useState<ClaudeLogin | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<KeyKind>(KEYS[0]!);
  const [key, setKey] = useState("");
  const open = useRef<ClaudeLogin | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      open.current?.cancel();
    };
  }, []);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const begin = () =>
    attempt(async () => {
      const l = await startClaudeLogin();
      if (!alive.current) return l.cancel();
      open.current = l;
      setLogin(l);
    });
  const finish = (e: React.FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      try {
        const claudeOauthToken = await login!.finish(code);
        await saveCredentials({ claudeOauthToken, defaultAgent: "claude" });
        onDone();
      } catch (err) {
        open.current = null;
        setLogin(null);
        setCode("");
        throw err;
      }
    });
  };
  const saveKey = (e: React.FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      if (!(await keyAccepted(kind, key.trim()))) throw new Error(`${kind.name} refuse cette clé. Vérifiez qu'elle est complète et active.`);
      await saveCredentials({ [kind.field]: key.trim(), defaultAgent: kind.field === "anthropicApiKey" ? "claude" : "pi" });
      await forgeStore.checkAccounts();
      onDone();
    });
  };

  return (
    <div className="fg-connect">
      <div className="fg-tabs" role="tablist" aria-label="Compte IA">
        <button role="tab" aria-selected={way === "claude"} onClick={() => setWay("claude")}>Abonnement Claude</button>
        <button role="tab" aria-selected={way === "key"} onClick={() => setWay("key")}>Clé API</button>
      </div>
      {way === "claude" ? (
        login ? (
          <form onSubmit={finish}>
            <ol className="fg-steps-text">
              <li><a href={login.url} target="_blank" rel="noreferrer">Ouvrez la page Claude <ArrowUpRight size={14} /></a> et autorisez l'accès.</li>
              <li>Copiez le code affiché, puis collez-le ici.</li>
            </ol>
            <div className="fg-field">
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" aria-label="Code de connexion" autoComplete="off" spellCheck={false} autoFocus />
              <button className="hz-btn hz-btn-primary" disabled={busy || !code.trim()}>{busy ? <LoaderCircle className="fg-spin" size={16} /> : null}Valider</button>
            </div>
          </form>
        ) : (
          <>
            <p>Avec un abonnement Claude Pro ou Max, l'agent utilise votre forfait. Rien à payer en plus, dans la limite de celui-ci.</p>
            <button className="hz-btn hz-btn-primary" onClick={begin} disabled={busy}>
              {busy ? <><LoaderCircle className="fg-spin" size={16} />Préparation</> : "Se connecter à Claude"}
            </button>
          </>
        )
      ) : (
        <form onSubmit={saveKey}>
          <p>Vous payez à l'usage, directement chez le fournisseur.</p>
          <label className="fg-label">
            Fournisseur
            <select value={kind.field} onChange={(e) => setKind(KEYS.find((k) => k.field === e.target.value)!)}>
              {KEYS.map((k) => <option key={k.field} value={k.field}>{k.name}</option>)}
            </select>
          </label>
          <div className="fg-field">
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Collez votre clé" aria-label={`Clé ${kind.name}`} autoComplete="off" />
            <button className="hz-btn hz-btn-primary" disabled={busy || !key.trim()}>{busy ? <LoaderCircle className="fg-spin" size={16} /> : null}Enregistrer</button>
          </div>
          <a href={kind.page} target="_blank" rel="noreferrer">Créer une clé chez {kind.name} <ArrowUpRight size={14} /></a>
        </form>
      )}
      {error && <p className="fg-error" role="alert">{error}</p>}
      <p className="fg-fine"><KeyRound size={13} /> Votre accès reste dans ce navigateur et sa machine Linux. unkernelOS n'a pas de serveur qui le reçoive.</p>
    </div>
  );
};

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
