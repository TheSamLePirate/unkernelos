import { ExternalLink, KeyRound, Terminal } from "lucide-react";
import { Effect } from "effect";
import React from "react";
import { appRuntime, GithubAuthService, VmService } from "../../../core/runtime.ts";
import type { CredentialsConfig } from "../../../core/schema.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { Button, Note, Row, SecretRow, Section, SelectRow, TextRow, ToggleRow } from "./kit.tsx";
import { updateCredentials, useCredentials } from "./use-config.ts";

/** Save, then write them where the machine's programs read them. */
const save = async (patch: Partial<CredentialsConfig>) => {
  // gh keeps its own copy of the token: signing out clears both.
  if (patch.githubToken === "") {
    await appRuntime.runPromise(Effect.flatMap(GithubAuthService, (g) => g.signOut()));
    return;
  }
  const next = await updateCredentials(patch);
  appRuntime.runFork(Effect.flatMap(VmService, (v) => v.syncCredentials(next)));
};

const starts = (prefix: string, what: string) => (v: string) => (v.startsWith(prefix) ? null : `${what} commence d’habitude par « ${prefix} ».`);

const EFFORT = [
  { value: "default", label: "Par défaut" },
  { value: "low", label: "Faible" },
  { value: "medium", label: "Moyen" },
  { value: "high", label: "Élevé" },
  { value: "xhigh", label: "Très élevé" },
  { value: "max", label: "Maximum" },
] as const;

export const AccountsSection: React.FC = () => {
  const c = useCredentials();
  return (
    <>
      <Note>
        <strong>Vos clés restent dans ce navigateur</strong> et dans votre machine Linux (<code>~/.unkernelos_env</code>). Elles ne passent par aucun serveur à nous. Toute personne qui utilise ce
        profil de navigateur peut s’en servir.
      </Note>

      <Section title="Claude" intro="Avec votre abonnement Pro ou Max, ou avec une clé facturée à l’usage.">
        <SecretRow
          label="Jeton d’abonnement"
          hint={
            <>
              Dans un terminal où Claude Code est déjà connecté, lancez <code>claude setup-token</code>, puis collez ce qui s’affiche.
            </>
          }
          placeholder="sk-ant-oat…"
          value={c.claudeOauthToken}
          check={starts("sk-ant-oat", "Ce jeton")}
          onSave={(claudeOauthToken) => void save({ claudeOauthToken })}
        />
        {!c.claudeOauthToken ? (
          <Row label="Obtenir le jeton ici" hint="La commande donne une adresse à ouvrir, puis attend le code que claude.ai vous donne.">
            <Button icon={Terminal} onClick={() => wmStore.openTerminalInDir("/home/user", "claude setup-token", "Jeton Claude")}>
              Lancer la commande
            </Button>
          </Row>
        ) : null}
        <SecretRow
          label="Clé d’API Anthropic"
          hint="Depuis console.anthropic.com. Facturée à l’usage."
          placeholder="sk-ant-api…"
          value={c.anthropicApiKey}
          check={(v) => (v.startsWith("sk-ant-oat") ? "C’est un jeton d’abonnement : collez-le dans la case du dessus." : starts("sk-ant-", "Cette clé")(v))}
          onSave={(anthropicApiKey) => void save({ anthropicApiKey })}
        />
        {c.claudeOauthToken && c.anthropicApiKey ? (
          <Note tone="warn">Les deux sont remplis. Forge utilise votre abonnement ; Claude Code lancé dans un terminal prend la clé d’API, facturée à l’usage.</Note>
        ) : null}
      </Section>

      <Section title="GitHub" intro="Pour cloner, envoyer vos versions et publier un site.">
        <Row label="Compte" hint={c.githubToken ? "Un jeton est enregistré." : "Connexion guidée, avec un code à saisir sur github.com."}>
          <Button icon={KeyRound} kind={c.githubToken ? "plain" : "primary"} onClick={() => wmStore.setGithubModal(true)}>
            {c.githubToken ? "Gérer la connexion" : "Se connecter"}
          </Button>
        </Row>
        <SecretRow
          label="Jeton d’accès"
          hint="Si vous préférez en créer un vous-même, avec les droits repo et workflow."
          placeholder="ghp_… ou github_pat_…"
          value={c.githubToken}
          check={(v) => (/^(gh[a-z]_|github_pat_)/.test(v) ? null : "Un jeton GitHub commence d’habitude par « ghp_ » ou « github_pat_ ».")}
          onSave={(githubToken) => void save({ githubToken })}
        />
        <TextRow label="Nom sur les commits" value={c.gitUserName} placeholder="Votre nom" onSave={(gitUserName) => void save({ gitUserName })} />
        <TextRow
          label="E-mail sur les commits"
          hint="Visible par tous dans un dépôt public."
          type="email"
          value={c.gitUserEmail}
          placeholder="vous@exemple.fr"
          onSave={(gitUserEmail) => void save({ gitUserEmail })}
        />
      </Section>

      <Section title="Autres fournisseurs d’IA" intro="Pour Pi, OpenCode, Codex et les autres agents.">
        <SecretRow label="OpenAI" placeholder="sk-…" value={c.openaiApiKey} check={starts("sk-", "Cette clé")} onSave={(openaiApiKey) => void save({ openaiApiKey })} />
        <SecretRow label="Google Gemini" placeholder="AIza…" value={c.geminiApiKey} onSave={(geminiApiKey) => void save({ geminiApiKey })} />
        <SecretRow label="OpenRouter" placeholder="sk-or-…" value={c.openrouterApiKey} check={starts("sk-or-", "Cette clé")} onSave={(openrouterApiKey) => void save({ openrouterApiKey })} />
      </Section>

      <Section title="Agents" intro="Comment ils démarrent depuis le Studio d’agents.">
        <SelectRow
          label="Agent par défaut"
          value={c.defaultAgent}
          options={[
            { value: "claude", label: "Claude Code" },
            { value: "pi", label: "Pi" },
          ]}
          onChange={(defaultAgent) => void save({ defaultAgent })}
        />
        <TextRow label="Modèle de Claude" hint="Vide : celui que Claude Code choisit." mono value={c.claudeModel} placeholder="claude-sonnet-5-6" onSave={(claudeModel) => void save({ claudeModel })} />
        <SelectRow label="Effort de Claude" hint="Plus d’effort : de meilleures réponses, plus lentes et plus chères." value={c.claudeEffort} options={EFFORT} onChange={(claudeEffort) => void save({ claudeEffort })} />
        <SelectRow
          label="Autorisations de Claude"
          hint="Ce qu’il peut faire sans demander. Il n’agit que dans la machine, mais il y a vos clés."
          value={c.claudePermissionMode}
          options={[
            { value: "default", label: "Demander à chaque fois" },
            { value: "auto", label: "Décider selon le risque" },
            { value: "acceptEdits", label: "Modifier les fichiers sans demander" },
            { value: "plan", label: "Proposer un plan seulement" },
            { value: "dontAsk", label: "Refuser ce qui n’est pas permis" },
            { value: "bypassPermissions", label: "Tout faire sans demander" },
          ]}
          onChange={(claudePermissionMode) => void save({ claudePermissionMode })}
        />
        <TextRow label="Fournisseur de Pi" mono value={c.piProvider} placeholder="anthropic" onSave={(piProvider) => void save({ piProvider })} />
        <TextRow label="Modèle de Pi" mono value={c.piModel} onSave={(piModel) => void save({ piModel })} />
        <SelectRow
          label="Réflexion de Pi"
          value={c.piThinking}
          options={[EFFORT[0], { value: "off", label: "Aucune" }, { value: "minimal", label: "Minimale" }, ...EFFORT.slice(1)]}
          onChange={(piThinking) => void save({ piThinking })}
        />
        <ToggleRow label="Pi agit sans demander" checked={c.piApprove} onChange={(piApprove) => void save({ piApprove })} />
        <Row label="Piloter unkernelOS depuis un agent" hint="Les commandes et le serveur MCP que vos agents peuvent utiliser.">
          <Button icon={ExternalLink} onClick={() => wmStore.openApp("agent-api")}>
            Voir l’interface
          </Button>
        </Row>
      </Section>
    </>
  );
};
