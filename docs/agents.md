# Les agents de code

Forge et le Studio d'agents font travailler cinq agents. Cette page dit comment les connecter, les régler et les tenir à jour ; la seconde moitié s'adresse à qui entretient unkernelOS.

## Les cinq

| Agent | Éditeur | Avec un compte | Avec une clé | Installation |
|---|---|---|---|---|
| Claude Code | Anthropic | Claude Pro ou Max | Anthropic | dans l'image |
| Codex | OpenAI | ChatGPT, si le forfait comprend Codex | OpenAI | 166 Mo, à la première utilisation |
| Antigravity | Google | compte Google | Google Gemini | 122 Mo |
| Grok Build | xAI | Grok (SuperGrok, X Premium+) ou Grok Build | xAI | 160 Mo |
| Pi | libre | ChatGPT, GitHub Copilot, xAI | OpenAI, Anthropic, Gemini, xAI, OpenRouter | dans l'image |

- Pour un abonnement Claude, prenez Claude Code : Anthropic le réserve à ses propres outils.
- Grok est le plus lent ici : une vingtaine de secondes avant le premier mot. Il occupe 720 Mo sur le disque.

## Choisir un agent

Sous la zone de texte de Forge, le bouton au petit robot nomme l'agent. Il ouvre la liste, le modèle et l'effort.

- **Dans un projet**, le choix vaut pour ce projet. **Sur l'accueil**, il devient l'agent par défaut.
- **Vous pouvez changer en cours de route.** Le nouvel agent reçoit la fin de la conversation et lit les fichiers.
- La liste des modèles vient du programme lui-même, avec votre compte. « Autre modèle… » accepte un nom exact. Le modèle et l'effort valent pour tous les projets de cet agent.

## Se connecter

Le choix d'un agent sans compte ouvre sa connexion. Elle est aussi dans « Réglages → Comptes → Agents de code ».

**Avec un compte**, trois cas, selon l'éditeur :

| | Ce que vous faites |
|---|---|
| Codex, Pi | ouvrir la page et y taper le code affiché |
| Claude Code, Antigravity | ouvrir la page, autoriser, puis coller ici le code qu'elle donne |
| Grok Build | ouvrir la page et autoriser ; elle est sur `cursor.com`, où xAI a réuni ses comptes |

C'est le programme de l'éditeur qui mène la connexion ; unkernelOS lit son écran et n'ouvre que les sites de cet éditeur. Pour Codex, la connexion par code peut être à activer dans ChatGPT, « Paramètres → Sécurité ».

**Avec une clé**, collez-la : elle est essayée aussitôt chez le fournisseur, qui la facture à l'usage.

**Un agent a un compte et une clé ?** « Il travaille avec » dit lequel sert, et permet d'en changer. Sans choix de votre part, le compte passe avant la clé. « Se déconnecter » et « Oublier cette clé » sont à côté. « Réglages → Avancé → Oublier les comptes et les clés » efface tout d'un coup.

Dans un projet [à part](forge.md#à-part-du-reste), l'agent ne reçoit que **ce** compte ou **cette** clé, pour la durée de la demande.

## Les versions

unkernelOS installe la version **qu'il a vérifiée**, pas la dernière parue. Les mises à jour automatiques des programmes sont coupées : un changement chez un éditeur ne casse pas vos projets du jour au lendemain.

- **Une version vérifiée plus récente existe** : Forge le dit au-dessus de la zone de texte. « Mettre à jour » suffit. « Réglages → Comptes → Mettre les agents à jour tout seuls » s'en charge à l'ouverture de Forge.
- **Vous voulez la toute dernière** : dans la fiche de l'agent, « Chercher une version plus récente », puis « Installer quand même ». C'est utile si un éditeur refuse soudain l'ancienne.
- **La nouvelle ne va pas** : « Revenir à… ». La version d'avant est toujours gardée.

Une nouvelle version prend la place de l'ancienne seulement après avoir démarré dans votre machine. Son empreinte est vérifiée avant.

Un programme que vous avez installé vous-même n'est jamais remplacé sans que vous le demandiez.

---

# Pour qui entretient unkernelOS

## Où c'est écrit

| Fichier | Contenu |
|---|---|
| `src/core/forge/agents.ts` | le registre : noms, connexions, sites permis, clés, options, listes de modèles |
| `src/core/forge/agent-versions.json` | les versions vérifiées, avec adresse, taille et empreinte |
| `src/core/forge/agent-releases.ts` | où chaque éditeur annonce sa dernière version |
| `src/core/forge/agent-setup.ts` | installer, mettre à jour, revenir en arrière |
| `src/core/forge/guest-scripts.ts` (`AGENT_SH`) | la commande exacte de chaque agent, et le compte qu'on lui prête |
| `src/core/forge/agent-log.ts` | la lecture de ce qu'ils écrivent |
| `src/core/forge/agent-login.ts`, `login-screen.ts` | leurs écrans de connexion |
| `scripts/agents/` | l'épreuve et la veille |

## L'épreuve

`scripts/agents/contract.ts` installe les **vrais programmes**, leur fait mener de vraies demandes avec les scripts de Forge, et lit leurs journaux avec son lecteur. Aucun compte : un faux modèle (`fake-model.ts`) répond à la place des quatre API.

Pour chaque agent : l'installation, la mise à jour et le retour en arrière ; une demande menée au bout ; les consignes du projet reçues ; la conversation reprise avec un modèle et un effort ; une clé refusée ; une limite atteinte ; l'arrêt ; la liste des modèles ; et l'ouverture de chaque connexion, jusqu'à l'adresse et au code, que personne n'utilise.

```bash
bun scripts/agents/contract.ts                  # les versions en service
bun scripts/agents/contract.ts codex --latest   # la dernière de Codex
```

Elle demande Linux sur arm64 : un exécuteur GitHub `ubuntu-24.04-arm`, ou la machine d'unkernelOS elle-même.

**Ce qu'elle ne voit pas** : une vraie connexion menée à son terme, et de vraies réponses d'un modèle. Après un changement dans les connexions, essayez avec un compte.

## La veille

Le workflow **Veille des agents** (`.github/workflows/agents.yml`) tourne chaque nuit :

1. il demande sa dernière version à chaque éditeur ;
2. il fait passer l'épreuve aux nouvelles, et le lundi aussi à celles en service, car une page de connexion peut changer sans nouvelle version ;
3. **ce qui passe** attend dans la branche `veille/agents`, avec une demande de fusion ;
4. **ce qui casse** ouvre un ticket « Veille des agents », ou s'ajoute à celui qui est ouvert, avec ce qui a échoué et le lien vers les nouveautés de l'éditeur.

L'épreuve tourne aussi sur chaque demande de fusion qui touche aux agents.

La partie qui exécute les programmes téléchargés n'a aucun droit sur le dépôt. Celle qui écrit vérifie d'abord que seuls des versions, des adresses connues et des empreintes ont changé.

Pour que la demande de fusion se crée seule, cochez « Allow GitHub Actions to create and approve pull requests » dans « Settings → Actions → General ». Sinon, le ticket donne le lien pour l'ouvrir. Pour lancer la veille sans attendre : onglet Actions, « Veille des agents », « Run workflow ».

GitHub suspend les tâches planifiées d'un dépôt sans activité depuis 60 jours, et prévient par e-mail.

## Quand la veille signale quelque chose

**Des versions ont passé l'épreuve.** Lisez les nouveautés liées dans la demande de fusion, puis fusionnez. Le site se met à jour, et Forge propose la version à chacun. Rien d'autre à faire.

**Une épreuve échoue.** Les gens gardent l'ancienne version, qui marche : ce n'est pas urgent, sauf si l'éditeur la coupe.

| Ce qui a échoué | Où regarder |
|---|---|
| s'installe et démarre | `agent-setup.ts` : l'archive a changé de forme (`PROGRAM`) |
| mène une demande, reprend, options | `AGENT_SH` : une option a changé de nom. Comparez avec `<programme> --help` |
| ses mots, ses actions | `agent-log.ts` : le format du journal a changé. Ajoutez l'exemple réel à `test/forge/agents.test.ts` |
| reçoit les consignes | le programme lit `AGENTS.md` autrement, ou demande une confiance |
| compte refusé, limite atteinte | `classifyError` et `readableError` |
| donne la liste de ses modèles | `LIST_MODELS` et `readModels` |
| sa connexion s'ouvre | `agents.ts` : commande, site (`hosts`), ou question posée d'abord (`ask`) |
| l'éditeur annonce une version | `agent-releases.ts` : l'adresse des versions a changé. Lisez son script d'installation |

Corrigez, relancez l'épreuve avec `--latest`, puis fusionnez le tout. La veille du lendemain avancera la version.

**Une version vérifiée se révèle mauvaise.** Remettez l'ancienne dans `agent-versions.json` (`git revert` de la fusion) : les nouvelles installations la prendront. Ceux qui ont déjà la mauvaise utilisent « Revenir à… ».

## Ajouter un agent

1. Le décrire dans `agents.ts` et ajouter son nom à `AgentKindSchema` (`src/core/schema.ts`).
2. Dire où sont ses versions (`agent-releases.ts`, `check-versions.ts`) et comment il se déballe (`agent-setup.ts`).
3. Lui donner sa commande dans `AGENT_SH`, avec son fichier de compte, et son dossier dans `AGENT_HOMES` (`cage.ts`).
4. Lire son journal dans `agent-log.ts`, avec de vraies lignes en test.
5. L'ajouter à `contract.ts` et le faire passer.
