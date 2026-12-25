/**
 * The Store's Linux apps. Every entry without `experimental` was installed and
 * started in the machine with this very recipe.
 *
 * Recipes for Chromium, Zed, Doom, mpv, llama.cpp and the SDL games follow
 * unkernel's launcher: SPDX MIT, Pooya Parsa / unkernel.
 */
import chatPage from "./chat-page.ts";
import { writeFile } from "./scripts.ts";
import type { AppCategory, LinuxApp } from "./types.ts";

export const CATEGORIES: readonly { readonly id: AppCategory; readonly label: string }[] = [
  { id: "web", label: "Navigateurs" },
  { id: "code", label: "Code" },
  { id: "ai", label: "IA" },
  { id: "terminal", label: "Terminal" },
  { id: "server", label: "Serveurs" },
  { id: "media", label: "Images et vidéo" },
  { id: "office", label: "Bureautique" },
  { id: "games", label: "Jeux" },
];

/** Mesa's OpenGL, which programs load without asking Debian for it. */
const GL = ["libegl1", "libegl-mesa0", "libgles2", "libgl1-mesa-dri"];
/** SDL games: without libdecor their window has no frame of its own to size by. */
const SDL = "SDL_VIDEO_WAYLAND_ALLOW_LIBDECOR=1 SDL_VIDEO_WAYLAND_PREFER_LIBDECOR=1";
const SDL_LIBS = [...GL, "libdecor-0-plugin-1-cairo"];

/** Write a file only if there is none: never over what the user changed. */
const seed = (path: string, text: string) =>
  `[ -e "$HOME/${path}" ] || { mkdir -p "$(dirname "$HOME/${path}")"; ${writeFile(`"$HOME/${path}"`, text)}; }`;

const FIREFOX_POLICY = JSON.stringify({
  policies: {
    DisableTelemetry: true,
    DisableFirefoxStudies: true,
    DontCheckDefaultBrowser: true,
    OverrideFirstRunPage: "",
    OverridePostUpdatePage: "",
    RequestedLocales: ["fr", "en-US"],
    Preferences: {
      // The desktop already draws a title bar.
      "browser.tabs.inTitlebar": { Value: 0, Status: "default" },
      // Closing the page of unkernelOS stops Firefox short: it is no crash, the tabs come back without a question.
      "browser.sessionstore.max_resumed_crashes": { Value: 1000, Status: "default" },
    },
  },
});

/** No tip of the day and no welcome over the first page. */
const LIBREOFFICE_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="FirstRun" oor:op="fuse"><value>false</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="ShowTipOfTheDay" oor:op="fuse"><value>false</value></prop></item>
</oor:items>
`;

const LLAMA_VERSION = "b12674";
const LLAMA_MODEL = "Qwen3-0.6B-Q4_K_M.gguf";
const ZED_VERSION = "1.29.3";

/**
 * The latest version of a program that comes as an npm archive, unpacked into
 * `dir`. npm unpacks in JavaScript, which takes minutes here: the Store fetches
 * the archive itself, checks it with the hash the registry gives, and lets tar
 * unpack it. `suffix` is what the arm64 build adds to the version, if anything.
 */
const npmArchive = (id: string, pkg: string, dir: string, bin: string, suffix = ""): string => `echo "kwstage download 2 80 Téléchargement"
python3 -I - "$D/files" <<'PY'
import base64, json, sys, urllib.request
def get(url, **headers):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "unkernelos-store", **headers}), timeout=60)
base = "https://registry.npmjs.org/${pkg}/"
found = json.load(get(base + "latest"))
print("${pkg}", found["version"])
dist = (json.load(get(base + found["version"] + "${suffix}")) if "${suffix}" else found)["dist"]
size = get(dist["tarball"], Range="bytes=0-0").headers["Content-Range"].split("/")[1]
algo, value = dist["integrity"].split()[0].split("-", 1)
assert algo == "sha512"
open(sys.argv[1], "w").write("%s .cache/${id}.tgz %s %s\\n" % (dist["tarball"], size, base64.b64decode(value).hex()))
PY
mkdir -p .cache .local/bin
kwget "$D/files" "env KW_STREAMS=8" || exit 90
echo "kwstage setup 80 100 Installation"
rm -rf ${dir} && mkdir -p ${dir}
tar -xzf .cache/${id}.tgz -C ${dir} --strip-components=1 --no-same-owner
chmod 755 ${dir}/${bin}
ln -sf "$HOME/${dir}/${bin}" .local/bin/${id}
rm -f .cache/${id}.tgz`;

const CODEX_BIN = "vendor/aarch64-unknown-linux-musl/bin/codex";

const NGINX_SITE = `server {
	listen 127.0.0.1:8088 default_server;
	root /home/user/site;
	index index.html;
	location / { try_files $uri $uri/ =404; autoindex on; }
}
`;
const NGINX_PAGE = `<!doctype html>
<html lang="fr">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Mon site</title>
<body style="font: 16px/1.6 system-ui; max-width: 40rem; margin: 15vh auto; padding: 0 1rem">
<h1>nginx répond.</h1>
<p>Cette page est le fichier <code>~/site/index.html</code> de votre machine. Modifiez-le, puis rechargez.</p>
`;

export const APPS: readonly LinuxApp[] = [
  // ---- web
  {
    id: "firefox",
    name: "Firefox",
    tagline: "Le navigateur de Mozilla, en français, dans sa propre fenêtre.",
    category: "web",
    sizeMiB: 330,
    downloadMiB: 90,
    needs: { memoryMiB: 2048, cpus: 2 },
    packages: ["firefox-esr", "firefox-esr-l10n-fr"],
    libs: GL,
    setup: `sudo -n install -d /etc/firefox/policies
${writeFile("/tmp/kw-policies.json", FIREFOX_POLICY)}
sudo -n install -m 644 /tmp/kw-policies.json /etc/firefox/policies/policies.json
rm -f /tmp/kw-policies.json`,
    launch: { kind: "window", command: "firefox-esr" },
    hint: "Le tout premier démarrage crée un profil : comptez une minute ou plus.",
    keywords: "internet web navigateur mozilla",
  },
  {
    id: "chromium",
    name: "Chromium",
    tagline: "Le navigateur libre à la base de Chrome, outils de développement compris.",
    category: "web",
    sizeMiB: 700,
    downloadMiB: 180,
    needs: { memoryMiB: 2048, cpus: 2, gl: true },
    packages: ["chromium", "chromium-l10n"],
    libs: [...GL, "libva2", "libva-drm2", "fonts-liberation", "dbus-daemon"],
    launch: {
      kind: "window",
      command: "dbus-run-session -- chromium --lang=fr --no-first-run --no-default-browser-check --disable-background-networking",
    },
    keywords: "internet web navigateur chrome google",
  },

  // ---- code
  {
    id: "zed",
    name: "Zed",
    tagline: "Éditeur de code rapide, dessiné par la carte graphique.",
    category: "code",
    sizeMiB: 280,
    downloadMiB: 90,
    needs: { vulkan: true, memoryMiB: 2048, cpus: 2 },
    libs: ["libvulkan1", "libwayland-client0", "libasound2t64", "libglib2.0-0t64"],
    downloads: [
      {
        url: `https://github.com/zed-industries/zed/releases/download/v${ZED_VERSION}/zed-linux-aarch64.tar.gz`,
        path: ".cache/unkernelos/zed.tar.gz",
        size: 86390607,
        sha256: "5f1de233ac02d8c9eff68e9ab4207274df3ddbd2cf9fa6f8a80ef5487f03e8ee",
      },
    ],
    setup: `rm -rf .local/zed.app
mkdir -p .local/bin
tar -xzf .cache/unkernelos/zed.tar.gz -C .local
rm -f .cache/unkernelos/zed.tar.gz
ln -sf "$HOME/.local/zed.app/bin/zed" .local/bin/zed
${seed(".config/zed/settings.json", `{\n  // Pas de portail de bureau ici : Zed ouvre ses propres boîtes de dialogue.\n  "use_system_path_prompts": false,\n  "auto_update": false,\n  "window_decorations": "server",\n  "theme": { "mode": "dark", "light": "One Light", "dark": "One Dark" }\n}\n`)}`,
    files: [".local/zed.app/bin/zed"],
    remove: [".local/zed.app", ".local/bin/zed"],
    launch: { kind: "window", command: ".local/zed.app/bin/zed --foreground workspace" },
    keywords: "editeur code ide",
  },
  {
    id: "neovim",
    name: "Neovim",
    tagline: "L’éditeur modal des habitués du clavier.",
    category: "code",
    sizeMiB: 45,
    downloadMiB: 12,
    packages: ["neovim"],
    launch: { kind: "terminal", command: "nvim" },
    hint: "Pour quitter : Échap, puis :q et Entrée.",
    keywords: "vim editeur",
  },
  {
    id: "lazygit",
    name: "lazygit",
    tagline: "Git au clavier : branches, commits et conflits dans le terminal.",
    category: "code",
    sizeMiB: 25,
    downloadMiB: 7,
    packages: ["lazygit"],
    launch: { kind: "terminal", command: "lazygit" },
    keywords: "git versions",
  },
  {
    id: "go",
    name: "Go",
    tagline: "Le compilateur et les outils du langage Go.",
    category: "code",
    sizeMiB: 260,
    downloadMiB: 60,
    packages: ["golang-go"],
    launch: { kind: "terminal", command: "go version; go env GOPATH; exec bash -l" },
    keywords: "golang langage compilateur",
  },
  {
    id: "uv",
    name: "uv",
    tagline: "Installe Python et ses paquets, vite.",
    category: "code",
    sizeMiB: 35,
    downloadMiB: 15,
    // The image's shim downloads the real program, checked, on its first call.
    setup: "/usr/lib/kw/bin/uv --version",
    source: "astral.sh",
    files: [".local/bin/uv"],
    remove: [".local/bin/uv", ".local/bin/uvx", ".cache/uv"],
    launch: { kind: "terminal", command: "uv --version; echo 'Pour commencer : uv init mon-projet'; exec bash -l" },
    keywords: "python pip paquets",
  },
  {
    id: "mousepad",
    name: "Mousepad",
    tagline: "Un bloc-notes simple, avec couleurs de syntaxe.",
    category: "code",
    sizeMiB: 45,
    downloadMiB: 12,
    packages: ["mousepad"],
    libs: ["dbus-daemon", "adwaita-icon-theme"],
    launch: { kind: "window", command: "dbus-run-session -- mousepad" },
    keywords: "texte bloc-notes editeur notepad",
  },

  // ---- ai
  {
    id: "claude",
    name: "Claude Code",
    tagline: "L’agent de code d’Anthropic, dans votre dossier de projet.",
    category: "ai",
    sizeMiB: 250,
    downloadMiB: 70,
    files: ["/usr/lib/kw/bin/claude"],
    launch: { kind: "terminal", command: "claude" },
    hint: "Ajoutez votre compte dans Réglages → Comptes.",
    keywords: "anthropic agent ia",
  },
  {
    id: "opencode",
    name: "OpenCode",
    tagline: "Agent de code libre, avec le modèle de votre choix.",
    category: "ai",
    sizeMiB: 260,
    downloadMiB: 130,
    setup: npmArchive("opencode", "@opencode/cli-linux-arm64", ".local/opencode", "bin/opencode"),
    source: "npm",
    files: [".local/bin/opencode"],
    // ~/.opencode may hold the person's own settings: only the program goes.
    remove: [".local/opencode", ".opencode/bin", ".local/bin/opencode"],
    launch: { kind: "terminal", command: "opencode" },
    hint: "Le premier démarrage prend une petite minute.",
    keywords: "agent ia",
  },
  {
    id: "codex",
    name: "Codex",
    tagline: "L’agent de code d’OpenAI.",
    category: "ai",
    sizeMiB: 420,
    downloadMiB: 160,
    setup: npmArchive("codex", "@openai/codex", ".local/codex", CODEX_BIN, "-linux-arm64"),
    source: "npm",
    files: [`.local/codex/${CODEX_BIN}`],
    remove: [".local/codex", ".local/bin/codex"],
    launch: { kind: "terminal", command: "codex" },
    hint: "Se connecte avec un compte ChatGPT ou une clé OpenAI.",
    keywords: "openai chatgpt agent ia",
  },
  {
    id: "llama",
    name: "Modèle local",
    tagline: "Qwen3 0,6B et llama.cpp : une IA qui tourne ici, sans compte.",
    category: "ai",
    sizeMiB: 480,
    downloadMiB: 410,
    needs: { vulkan: true, memoryMiB: 2048, cpus: 2 },
    libs: ["libgomp1", "libssl3t64", "libvulkan1"],
    downloads: [
      {
        url: `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_VERSION}/llama-${LLAMA_VERSION}-bin-ubuntu-vulkan-arm64.tar.gz`,
        path: ".cache/unkernelos/llama.tar.gz",
        size: 30032109,
        sha256: "b909ff920a08a751c79d3d09a335be2b939bc8f73d3bd2841d9fa21dc136b9f8",
      },
      {
        url: `https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/${LLAMA_MODEL}`,
        path: `.local/share/llama/${LLAMA_MODEL}`,
        size: 396705472,
        sha256: "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a",
      },
    ],
    setup: `rm -rf .local/llama.cpp
mkdir -p .local/llama.cpp
tar -xzf .cache/unkernelos/llama.tar.gz -C .local/llama.cpp --strip-components=1
mkdir -p .local/llama.cpp/page
${writeFile(".local/llama.cpp/page/index.html", chatPage)}
rm -f .cache/unkernelos/llama.tar.gz`,
    files: [".local/llama.cpp/llama-server", `.local/share/llama/${LLAMA_MODEL}`],
    remove: [".local/llama.cpp", ".local/share/llama"],
    launch: {
      kind: "service",
      port: 8091,
      web: true,
      start: `setsid bash -lc 'exec "$HOME/.local/llama.cpp/llama-server" -m "$HOME/.local/share/llama/${LLAMA_MODEL}" --host 127.0.0.1 --port 8091 -ngl 99 -c 2048 -np 1 --reasoning-budget 0 --path "$HOME/.local/llama.cpp/page"' > /tmp/llama-server.log 2>&1 < /dev/null &`,
      stop: "pkill -x llama-server",
    },
    hint: "La conversation s’ouvre dans une page. Rien ne quitte ce navigateur.",
    keywords: "ollama llama qwen ia hors ligne chat",
  },

  // ---- terminal
  {
    id: "htop",
    name: "htop",
    tagline: "Ce qui tourne dans la machine, et ce que ça consomme.",
    category: "terminal",
    sizeMiB: 1,
    downloadMiB: 1,
    packages: ["htop"],
    launch: { kind: "terminal", command: "htop" },
    keywords: "processus memoire",
  },
  {
    id: "btop",
    name: "btop",
    tagline: "Processeurs, mémoire, disques et réseau en graphiques.",
    category: "terminal",
    sizeMiB: 4,
    downloadMiB: 2,
    packages: ["btop"],
    launch: { kind: "terminal", command: "btop --utf-force" },
    keywords: "processus memoire moniteur",
  },
  {
    id: "tmux",
    name: "tmux",
    tagline: "Plusieurs terminaux dans un seul, gardés quand la fenêtre se ferme.",
    category: "terminal",
    sizeMiB: 2,
    downloadMiB: 1,
    packages: ["tmux"],
    launch: { kind: "terminal", command: "tmux new-session -A -s principal" },
    keywords: "multiplexeur",
  },
  {
    id: "mc",
    name: "Midnight Commander",
    tagline: "Gestionnaire de fichiers à deux panneaux, au clavier ou à la souris.",
    category: "terminal",
    sizeMiB: 10,
    downloadMiB: 3,
    packages: ["mc"],
    launch: { kind: "terminal", command: "mc" },
    keywords: "fichiers explorateur",
  },

  // ---- servers
  {
    id: "sqlite",
    name: "SQLite",
    tagline: "Une base de données dans un simple fichier.",
    category: "server",
    sizeMiB: 2,
    downloadMiB: 1,
    packages: ["sqlite3"],
    launch: { kind: "terminal", command: 'mkdir -p "$HOME/bases" && sqlite3 -box "$HOME/bases/essai.db"' },
    hint: "La base est ~/bases/essai.db. « .help » montre les commandes, « .quit » ferme.",
    keywords: "sql base de donnees",
  },
  {
    id: "postgresql",
    name: "PostgreSQL",
    tagline: "La base de données de référence, avec un compte prêt à l’emploi.",
    category: "server",
    sizeMiB: 75,
    downloadMiB: 20,
    packages: ["postgresql"],
    setup: `v=$(ls /etc/postgresql | sort -n | tail -n 1)
sudo -n pg_ctlcluster "$v" main start || sudo -n pg_ctlcluster "$v" main status
sudo -n runuser -u postgres -- psql -XtAc "SELECT 1 FROM pg_roles WHERE rolname = 'user'" | grep -q 1 || sudo -n runuser -u postgres -- createuser -s user
sudo -n runuser -u postgres -- psql -XtAc "SELECT 1 FROM pg_database WHERE datname = 'user'" | grep -q 1 || sudo -n runuser -u postgres -- createdb -O user user`,
    launch: {
      kind: "service",
      port: 5432,
      start: 'sudo -n pg_ctlcluster "$(ls /etc/postgresql | sort -n | tail -n 1)" main start',
      stop: 'sudo -n pg_ctlcluster "$(ls /etc/postgresql | sort -n | tail -n 1)" main stop',
      client: "psql",
    },
    hint: "Écoute sur localhost:5432, utilisateur et base « user ».",
    keywords: "postgres sql base de donnees psql",
  },
  {
    id: "valkey",
    name: "Valkey",
    tagline: "Cache et base clé-valeur en mémoire, compatible Redis.",
    category: "server",
    sizeMiB: 12,
    downloadMiB: 3,
    packages: ["valkey-server", "valkey-tools"],
    launch: {
      kind: "service",
      port: 6379,
      start: `mkdir -p "$HOME/.local/share/valkey"
valkey-server --bind 127.0.0.1 --port 6379 --daemonize yes --dir "$HOME/.local/share/valkey" --appendonly yes --logfile "$HOME/.local/share/valkey/valkey.log"`,
      stop: "valkey-cli shutdown",
      client: "valkey-cli",
    },
    hint: "Écoute sur localhost:6379. Les données restent dans ~/.local/share/valkey.",
    keywords: "redis cache",
  },
  {
    id: "nginx",
    name: "nginx",
    tagline: "Serveur web : votre dossier ~/site, visible dans un aperçu.",
    category: "server",
    sizeMiB: 6,
    downloadMiB: 2,
    packages: ["nginx"],
    setup: `${writeFile("/tmp/kw-site", NGINX_SITE)}
sudo -n install -m 644 /tmp/kw-site /etc/nginx/sites-available/default
rm -f /tmp/kw-site
sudo -n sed -i 's/^user .*/user user;/' /etc/nginx/nginx.conf
${seed("site/index.html", NGINX_PAGE)}
sudo -n nginx -t`,
    launch: { kind: "service", port: 8088, web: true, start: "sudo -n nginx", stop: "sudo -n nginx -s stop" },
    keywords: "web http site serveur",
  },

  // ---- media
  {
    id: "mpv",
    name: "mpv",
    tagline: "Lecteur vidéo et audio, décodé par votre navigateur.",
    category: "media",
    sizeMiB: 190,
    downloadMiB: 55,
    needs: { gl: true, cpus: 2 },
    packages: ["mpv"],
    libs: GL,
    setup: seed(
      ".config/mpv/mpv.conf",
      `# Écrit par le Store d’unkernelOS ; modifiable.\nhwdec=vaapi\nvo=dmabuf-wayland,wlshm\nvideo-sync=desync\nao=alsa\n`,
    ),
    launch: { kind: "window", command: "mpv --force-window=yes --idle=yes --player-operation-mode=pseudo-gui" },
    hint: "Déposez une vidéo dans la fenêtre, ou tapez « mpv fichier » dans un terminal.",
    keywords: "video film musique vlc lecteur",
  },
  {
    id: "gimp",
    name: "GIMP",
    tagline: "Retouche photo et dessin, avec calques et filtres.",
    category: "media",
    sizeMiB: 330,
    downloadMiB: 80,
    needs: { memoryMiB: 2048, cpus: 2 },
    packages: ["gimp"],
    libs: ["dbus-daemon"],
    launch: { kind: "window", command: "dbus-run-session -- gimp" },
    hint: "Plus à l’aise sur un grand écran.",
    keywords: "image photo dessin photoshop",
  },
  {
    id: "inkscape",
    name: "Inkscape",
    tagline: "Dessin vectoriel : logos, affiches, fichiers SVG.",
    category: "media",
    sizeMiB: 330,
    downloadMiB: 80,
    needs: { memoryMiB: 2048, cpus: 2 },
    packages: ["inkscape"],
    libs: ["dbus-daemon", "adwaita-icon-theme"],
    launch: { kind: "window", command: "dbus-run-session -- inkscape" },
    hint: "Plus à l’aise sur un grand écran.",
    keywords: "image vecteur svg illustrator",
  },

  // ---- office
  {
    id: "writer",
    name: "LibreOffice Writer",
    tagline: "Traitement de texte, lit et écrit les fichiers Word.",
    category: "office",
    sizeMiB: 420,
    downloadMiB: 110,
    needs: { memoryMiB: 2048, cpus: 2 },
    packages: ["libreoffice-writer", "libreoffice-gtk3", "libreoffice-l10n-fr"],
    libs: ["dbus-daemon", "fonts-liberation"],
    setup: seed(".config/libreoffice/4/user/registrymodifications.xcu", LIBREOFFICE_SETTINGS),
    launch: { kind: "window", command: "dbus-run-session -- libreoffice --nologo --norestore --writer" },
    hint: "Le premier démarrage prend une à deux minutes.",
    keywords: "word document texte office bureautique",
  },
  {
    id: "evince",
    name: "Evince",
    tagline: "Lecteur de PDF.",
    category: "office",
    sizeMiB: 60,
    downloadMiB: 16,
    packages: ["evince"],
    libs: ["dbus-daemon", "adwaita-icon-theme"],
    launch: { kind: "window", command: "dbus-run-session -- evince" },
    keywords: "pdf document lecteur",
  },

  // ---- games
  {
    id: "doom",
    name: "Doom (Freedoom)",
    tagline: "Le jeu de tir de 1993, avec des niveaux libres.",
    category: "games",
    sizeMiB: 190,
    downloadMiB: 45,
    needs: { gl: true, cpus: 2 },
    packages: ["dsda-doom", "freedoom"],
    libs: SDL_LIBS,
    launch: { kind: "window", command: `env ${SDL} /usr/games/dsda-doom -iwad freedoom1.wad -vidmode gl -geom 640x480w` },
    hint: "Flèches pour bouger, Ctrl pour tirer, Espace pour ouvrir. Un clavier est nécessaire.",
    keywords: "jeu tir fps",
  },
  {
    id: "neverball",
    name: "Neverball",
    tagline: "Inclinez le plateau, guidez la bille jusqu’à la sortie.",
    category: "games",
    sizeMiB: 130,
    downloadMiB: 60,
    needs: { gl: true, cpus: 2 },
    packages: ["neverball"],
    libs: SDL_LIBS,
    launch: { kind: "window", command: `env ${SDL} /usr/games/neverball` },
    hint: "Se joue à la souris.",
    keywords: "jeu bille adresse 3d",
  },
  {
    id: "puzzles",
    name: "Démineur",
    tagline: "Le classique, et 39 autres casse-têtes de Simon Tatham.",
    category: "games",
    sizeMiB: 40,
    downloadMiB: 10,
    packages: ["sgt-puzzles"],
    launch: { kind: "window", command: "/usr/games/sgt-mines" },
    hint: "Les autres sont dans /usr/games : sgt-solo (sudoku), sgt-net, sgt-loopy…",
    keywords: "jeu demineur sudoku reflexion puzzle",
  },
  {
    id: "supertuxkart",
    name: "SuperTuxKart",
    tagline: "Course de karts en 3D avec Tux et ses amis.",
    category: "games",
    sizeMiB: 850,
    downloadMiB: 680,
    needs: { gl: true, memoryMiB: 3072, cpus: 4 },
    packages: ["supertuxkart"],
    libs: SDL_LIBS,
    launch: { kind: "window", command: `env ${SDL} /usr/games/supertuxkart --screensize=800x600` },
    experimental: "Téléchargement de 680 Mo, pas encore essayé ici.",
    keywords: "jeu course kart mario",
  },
];

const byId = new Map(APPS.map((a) => [a.id, a]));
export const appById = (id: string): LinuxApp | undefined => byId.get(id);
