/** What the Git app runs in Linux to put a project on GitHub Pages. Text only, so that a test can run it. */
import { SECRET_PATTERN } from "./forge/publish.ts";

export const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

const DEFAULT_GITIGNORE = `node_modules/
.DS_Store
.env
.env.local
.env.*.local
*.log
.cache/
__pycache__/
.venv/
`;

const PAGES_WORKFLOW_YAML = `name: Deploy to GitHub Pages

on:
  push:
    branches: ["main", "master"]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      - name: Setup Pages
        id: pages
        uses: actions/configure-pages@v5
      - name: Setup Bun (if bun lockfile exists)
        if: hashFiles('bun.lock', 'bun.lockb') != ''
        uses: oven-sh/setup-bun@v2
      - name: Setup Node (if package.json exists)
        if: hashFiles('package.json') != ''
        uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Build if package.json has a build script
        env:
          VITE_BASE_PATH: /\${{ github.event.repository.name }}/
          PUBLIC_URL: /\${{ github.event.repository.name }}/
        run: |
          if [ -f package.json ] && node -e "const p=require('./package.json'); process.exit(p.scripts && p.scripts.build ? 0 : 1)"; then
            if command -v bun >/dev/null 2>&1 && { [ -f bun.lock ] || [ -f bun.lockb ]; }; then
              bun install
              bun run build
            else
              npm install
              npm run build
            fi
          fi
      - name: Determine publish directory
        id: pub
        run: |
          if [ -d dist ]; then echo "dir=dist" >> "$GITHUB_OUTPUT";
          elif [ -d build ]; then echo "dir=build" >> "$GITHUB_OUTPUT";
          elif [ -d out ]; then echo "dir=out" >> "$GITHUB_OUTPUT";
          else echo "dir=." >> "$GITHUB_OUTPUT"; fi
      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: \${{ steps.pub.outputs.dir }}

  deploy:
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
`;

export const ENSURE_GITIGNORE_SNIPPET = `
if [ ! -f .gitignore ]; then
  cat <<'GITIGNORE_EOF' > .gitignore
${DEFAULT_GITIGNORE}GITIGNORE_EOF
fi
`.trim();

/** Expects GH_TOKEN and KNOWN_SECRETS (one a line) in the environment. */
export const pagesScript = ({ repoDir, repo, isPrivate, name, email, message }: {
  readonly repoDir: string;
  /** Already reduced to the characters GitHub allows. */
  readonly repo: string;
  readonly isPrivate: boolean;
  readonly name: string;
  readonly email: string;
  readonly message: string;
}): string => `PATTERN=${sq(SECRET_PATTERN)}
set -e
command -v git >/dev/null 2>&1 || { echo "git n'est pas installé : ouvrez « Outils à installer »." >&2; exit 1; }
command -v gh >/dev/null 2>&1 || { echo "gh n'est pas installé : ouvrez « Outils à installer »." >&2; exit 1; }

if [ -z "$GH_TOKEN" ]; then
  echo "Connectez d'abord votre compte GitHub." >&2
  exit 1
fi

case ${sq(repoDir)} in
  /|/home|/home/user|/home/user/workspace)
    echo "Ce dossier contient tous vos projets. Ouvrez celui à mettre en ligne (« Changer de dossier »)." >&2
    exit 1 ;;
esac
mkdir -p ${sq(repoDir)}
cd ${sq(repoDir)}

GH_USER="$(gh api user --jq .login)"
if [ -z "$GH_USER" ]; then
  echo "GitHub ne répond pas. Vérifiez votre connexion et le relais réseau." >&2
  exit 1
fi
echo "GH_USER=$GH_USER"
REMOTE_URL="https://github.com/$GH_USER/${repo}.git"

# A repository of that name belongs to this project only if the project already points to it.
EXISTS=0
if gh repo view "$GH_USER/${repo}" >/dev/null 2>&1; then
  EXISTS=1
  LINKED="$(git config --get remote.origin.url 2>/dev/null | sed -E 's#^(https?://)[^/@]+@#\\1#; s#^git@github.com:#https://github.com/#; s#\\.git$##' | tr '[:upper:]' '[:lower:]')"
  WANTED="$(printf '%s' "\${REMOTE_URL%.git}" | tr '[:upper:]' '[:lower:]')"
  if [ "$LINKED" != "$WANTED" ]; then
    echo "Vous avez déjà un dépôt « ${repo} » sur GitHub, pour un autre projet. Choisissez un autre nom." >&2
    exit 1
  fi
fi

# Verify directory has at least one project file (ignoring .git)
if [ -z "$(find . -maxdepth 2 -mindepth 1 ! -name '.git' ! -name '.gitignore' 2>/dev/null | head -n1)" ]; then
  echo "Ce dossier est vide." >&2
  exit 1
fi

if [ ! -d .git ]; then
  git init -b main
fi
git config user.name ${sq(name)}
git config user.email ${sq(email)}
${ENSURE_GITIGNORE_SNIPPET}

# Ensure branch is named main
CUR_BRANCH="$(git branch --show-current 2>/dev/null || true)"
if [ -n "$CUR_BRANCH" ] && [ "$CUR_BRANCH" != "main" ]; then
  git branch -M main
fi

# Add GitHub Pages Actions workflow if none exists
mkdir -p .github/workflows
if [ ! -f .github/workflows/pages.yml ] && [ ! -f .github/workflows/deploy-pages.yml ]; then
  cat <<'PAGES_YAML_EOF' > .github/workflows/pages.yml
${PAGES_WORKFLOW_YAML}PAGES_YAML_EOF
fi

git add -A
if ! git diff --cached --quiet; then
  git commit -m ${sq(message || "Mise en ligne")}
elif ! git rev-parse --verify HEAD >/dev/null 2>&1; then
  echo "Il n'y a rien à enregistrer dans ce dossier." >&2
  exit 1
fi

# Nothing leaves with a key in it: not in the files, not in what the history would show.
LEAKS="$({ git grep -lIE -e "$PATTERN" HEAD || true
  [ -z "$KNOWN_SECRETS" ] || printf '%s\\n' "$KNOWN_SECRETS" | git grep -lIF -f - HEAD || true
  git ls-files | grep -E '(^|/)\\.env(\\.|$)' | grep -vE '\\.(example|sample|template)$' || true
} | sed 's/^HEAD://' | sort -u)"
if [ -n "$LEAKS" ]; then
  echo "Une clé secrète se trouve dans le projet. Publiée, n'importe qui pourrait s'en servir :" >&2
  printf '%s\\n' "$LEAKS" >&2
  exit 1
fi
if [ -n "$(git log -E -G"$PATTERN" --format=%h HEAD | head -n1)" ]; then
  echo "Une clé secrète figure dans l'historique du projet. Publiez avec Forge : il n'envoie alors que l'état actuel." >&2
  exit 1
fi

if [ "$EXISTS" = 0 ]; then
  echo "Creating repository $GH_USER/${repo}..."
  gh repo create "$GH_USER/${repo}" ${isPrivate ? "--private" : "--public"} --description "Built & hosted via unkernelOS"
fi

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REMOTE_URL"
else
  git remote add origin "$REMOTE_URL"
fi

# Never forced: what is there may exist nowhere else. Tried first, so that a refusal changes nothing on GitHub.
if ! TRY="$(git push --dry-run origin HEAD:main 2>&1)"; then
  case "$TRY" in
    *rejected*) echo "Le dépôt « ${repo} » contient des changements que ce projet n'a pas. Rien n'a été remplacé. Utilisez « Recevoir », puis recommencez." >&2 ;;
    *) printf 'GitHub a refusé l’envoi. Rien n’a été remplacé.\\n%s\\n' "$TRY" >&2 ;;
  esac
  exit 1
fi

# Enable GitHub Pages (workflow build_type) BEFORE push so the first push deploys cleanly
gh api --method POST "/repos/$GH_USER/${repo}/pages" -f build_type=workflow >/dev/null 2>&1 || \
  gh api --method PUT "/repos/$GH_USER/${repo}/pages" -f build_type=workflow >/dev/null 2>&1 || true

echo "Pushing branch main to $REMOTE_URL..."
git push -u origin HEAD:main 2>&1

# Ensure Pages is active after push too (required on some accounts until first branch exists)
gh api --method POST "/repos/$GH_USER/${repo}/pages" -f build_type=workflow >/dev/null 2>&1 || \
  gh api --method PUT "/repos/$GH_USER/${repo}/pages" -f build_type=workflow >/dev/null 2>&1 || true

ACTUAL_PAGES="$(gh api "/repos/$GH_USER/${repo}/pages" --jq .html_url 2>/dev/null || true)"
if [ -z "$ACTUAL_PAGES" ]; then
  ACTUAL_PAGES="https://$(printf '%s' "$GH_USER" | tr '[:upper:]' '[:lower:]').github.io/${repo}/"
fi

echo "REPO_URL=https://github.com/$GH_USER/${repo}"
echo "PAGES_URL=$ACTUAL_PAGES"
echo "ACTIONS_URL=https://github.com/$GH_USER/${repo}/actions"
`;
