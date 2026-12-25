import { ExternalLink, KeyRound } from "lucide-react";
import { Effect } from "effect";
import React, { useEffect } from "react";
import { newer } from "../../../core/forge/agent-releases.ts";
import { agentStore, useAgents } from "../../../core/forge/agent-store.ts";
import { accessOf, AGENT_IDS, AGENTS } from "../../../core/forge/agents.ts";
import { appRuntime, GithubAuthService, useVm, VmService } from "../../../core/runtime.ts";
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

/** The five agents: what each works with, its version, and the way to change both. */
const AgentsSection: React.FC = () => {
  const c = useCredentials();
  const { programs, signedIn, ready, latest, checking, unreachable } = useAgents();
  const running = useVm((v) => v.phase === "running");
  useEffect(() => {
    if (running) void agentStore.refresh();
  }, [running]);
  const newest = AGENT_IDS.filter((id) => latest[id] && programs[id] && newer(latest[id].version, programs[id].version || "0.0.0"));
  return (
    <Section title="Agents de code" intro="Ils écrivent vos apps dans Forge et travaillent dans le Studio d’agents. Chacun se connecte avec votre abonnement, ou avec une clé.">
      <SelectRow
        label="Agent par défaut"
        hint="Dans Forge, chaque projet peut aussi avoir le sien."
        value={c.defaultAgent}
        options={AGENT_IDS.map((id) => ({ value: id, label: AGENTS[id].name }))}
        onChange={(defaultAgent) => void save({ defaultAgent })}
      />
      {AGENT_IDS.map((id) => {
        const access = accessOf(c, signedIn, id);
        const p = programs[id];
        const update = agentStore.update(id);
        return (
          <Row key={id} label={AGENTS[id].name} hint={ready ? `${access ? access.label : "Pas de compte"}. ${p ? `Version ${p.version || "inconnue"}${update ? `, la ${update.version} est disponible` : ""}.` : "Pas installé."}` : AGENTS[id].tagline}>
            <Button kind={ready && update ? "primary" : "plain"} disabled={!ready} onClick={() => wmStore.setAgentModal(id)}>
              {access ? "Gérer" : "Connecter"}
            </Button>
          </Row>
        );
      })}
      <Row
        label="Versions"
        hint={checking ? "Recherche chez les cinq éditeurs…" : Object.keys(latest).length ? `${newest.length ? `Plus récent chez l’éditeur : ${newest.map((id) => `${AGENTS[id].name} ${latest[id]!.version}`).join(", ")}.` : "Tous les agents installés sont à jour."}${unreachable.length ? ` Sans réponse : ${unreachable.map((id) => AGENTS[id].maker).join(", ")}.` : ""}` : "unkernelOS installe les versions qu’il a vérifiées. Elles sont contrôlées chaque jour."}
      >
        <Button busy={checking} disabled={!ready} onClick={() => void agentStore.checkLatest()}>Chercher</Button>
      </Row>
      <ToggleRow label="Mettre les agents à jour tout seuls" hint="Quand Forge s’ouvre et qu’aucun agent ne travaille, vers la version que nous avons vérifiée. De 6 à 170 Mo par agent." checked={c.agentAutoUpdate} onChange={(agentAutoUpdate) => void save({ agentAutoUpdate })} />
    </Section>
  );
};

export const AccountsSection: React.FC = () => {
  const c = useCredentials();
  return (
    <>
      <Note>
        <strong>Vos clés restent dans ce navigateur</strong> et dans votre machine Linux (<code>~/.unkernelos_env</code>). Elles ne passent par aucun serveur à nous. Toute personne qui utilise ce
        profil de navigateur peut s’en servir.
      </Note>

      <AgentsSection />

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

      <Section title="Clés d’API" intro="Facturées à l’usage par chaque fournisseur. Les agents de Forge, du Studio et des terminaux s’en servent.">
        <SecretRow
          label="Anthropic"
          hint="Depuis platform.claude.com."
          placeholder="sk-ant-api…"
          value={c.anthropicApiKey}
          check={(v) => (v.startsWith("sk-ant-oat") ? "C’est un jeton d’abonnement : collez-le dans « Jeton d’abonnement Claude »." : starts("sk-ant-", "Cette clé")(v))}
          onSave={(anthropicApiKey) => void save({ anthropicApiKey })}
        />
        <SecretRow label="OpenAI" placeholder="sk-…" value={c.openaiApiKey} check={starts("sk-", "Cette clé")} onSave={(openaiApiKey) => void save({ openaiApiKey })} />
        <SecretRow label="Google Gemini" placeholder="AIza…" value={c.geminiApiKey} onSave={(geminiApiKey) => void save({ geminiApiKey })} />
        <SecretRow label="xAI" placeholder="xai-…" value={c.xaiApiKey} check={starts("xai-", "Cette clé")} onSave={(xaiApiKey) => void save({ xaiApiKey })} />
        <SecretRow label="OpenRouter" placeholder="sk-or-…" value={c.openrouterApiKey} check={starts("sk-or-", "Cette clé")} onSave={(openrouterApiKey) => void save({ openrouterApiKey })} />
        <SecretRow
          label="Jeton d’abonnement Claude"
          hint={<>Forge l’obtient pour vous en vous connectant. Vous pouvez aussi coller celui que donne <code>claude setup-token</code>.</>}
          placeholder="sk-ant-oat…"
          value={c.claudeOauthToken}
          check={starts("sk-ant-oat", "Ce jeton")}
          onSave={(claudeOauthToken) => void save({ claudeOauthToken })}
        />
        {c.claudeOauthToken && c.anthropicApiKey ? (
          <Note tone="warn">Claude a un abonnement et une clé. Forge utilise ce que vous avez choisi plus haut ; Claude Code lancé dans un terminal prend la clé, facturée à l’usage.</Note>
        ) : null}
      </Section>

      <Section title="Studio d’agents" intro="Ce qui ne vaut que pour les agents lancés dans un terminal.">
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
