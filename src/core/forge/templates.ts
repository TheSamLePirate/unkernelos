/** Starting points for a project. Each one runs as soon as it is written: nothing to configure. */

export type TemplateId = "site" | "game" | "react" | "server" | "node" | "blank";

export interface ForgeTemplate {
  readonly id: TemplateId;
  readonly name: string;
  readonly tagline: string;
  readonly tech: string;
  /** Can go on GitHub Pages. */
  readonly publishable: boolean;
  readonly packages: readonly string[];
  readonly devPackages?: readonly string[];
  readonly ideas: readonly string[];
  readonly files: (title: string) => Record<string, string>;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const page = (title: string, body: string, script: string, description: string) => `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
${body}
    <script type="module" src="${script}"></script>
  </body>
</html>
`;

const webPackage = (name: string) =>
  `${JSON.stringify(
    {
      name,
      private: true,
      type: "module",
      scripts: {
        dev: "bun ./index.html",
        build: "bun build ./index.html --outdir=dist --minify",
      },
    },
    null,
    2,
  )}\n`;

/** What the agent needs to know to build something that runs here and publishes as is. */
export function agentGuide(template: ForgeTemplate): string {
  const web = template.publishable
    ? `- C'est un site statique : \`bun run build\` doit produire \`dist/index.html\`, publié sur GitHub Pages dans un sous-dossier. Pas de serveur, pas de chemin absolu (\`/image.png\`) : écris \`./image.png\`.
- \`bun ./index.html\` sert et assemble l'app. Une image, un son ou un JSON utilisé par du code s'importe (\`import url from "./image.png"\`), sinon il manquera en ligne.
- Garde les données de l'utilisateur dans \`localStorage\` ou IndexedDB.
`
    : `- C'est une app avec serveur. Le port est dans \`process.env.PORT\`. Elle tourne dans la machine, pas sur GitHub Pages.
`;
  return `# Projet Forge

Tu travailles dans unkernelOS, un vrai Linux qui tourne dans le navigateur. La personne voit l'app dans un aperçu, à côté de la conversation. Elle n'est pas forcément développeuse.

- Réponds dans la langue de la personne, en phrases courtes, sans jargon. Dis ce qui a changé et ce qu'elle peut essayer.
- Ne demande une précision que si tu ne peux vraiment pas choisir. Sinon, choisis bien et avance.
- L'aperçu tourne déjà (\`bun run dev\`) et se recharge tout seul : ne lance pas de serveur.
- Les versions sont enregistrées après chaque demande : pas de commit, pas de push.
${web}- Bun, Node, Python et git sont installés. Tu travailles à part du reste de la machine, sans \`sudo\` : si un paquet système manque, dis-le, la personne peut l'installer depuis le Terminal ou le Catalogue. Ajoute une dépendance avec \`bun add\` seulement si elle évite beaucoup de code.
- Le résultat doit être soigné : pensé d'abord pour le téléphone, lisible, utilisable au clavier, avec des états vides et des erreurs clairs. Évite l'allure de modèle tout fait.
- Avant de finir, vérifie que ${template.publishable ? "`bun run build` passe" : "le serveur démarre sans erreur"}.
- N'écris jamais de clé ni de mot de passe dans le code.
`;
}

const SITE_CSS = `:root {
  color-scheme: light dark;
  --paper: light-dark(#e9eff5, #10202e);
  --ink: light-dark(#12304a, #e3edf5);
  --soft: light-dark(#4b6479, #9db3c4);
  --line: light-dark(#c4d2de, #29404f);
  --accent: light-dark(#0b6e6e, #f2c14e);
  font: 400 1.0625rem/1.6 system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); }
main { max-width: 68rem; margin: auto; padding: clamp(1.25rem, 5vw, 4rem); }
h1, h2 { line-height: 1.02; text-wrap: balance; }
h1 { font-size: clamp(2.75rem, 11vw, 6.5rem); font-weight: 750; letter-spacing: -0.045em; margin: 18vh 0 1.5rem; }
h2 { font-size: 1.6rem; margin: 0 0 .5rem; }
.lead { max-width: 34rem; font-size: 1.25rem; color: var(--soft); }
a { color: var(--accent); text-underline-offset: .2em; }
.button { display: inline-block; margin-top: 1rem; padding: .8rem 1.4rem; border-radius: .5rem; background: var(--ink); color: var(--paper); text-decoration: none; }
.button:hover { background: var(--accent); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); gap: 2.5rem; margin: 14vh 0 4rem; padding-top: 2.5rem; border-top: 1px solid var(--line); }
.grid p { margin: 0; color: var(--soft); }
footer { padding-top: 1.5rem; border-top: 1px solid var(--line); color: var(--soft); font-size: .95rem; }
`;

const GAME_TS = `// Attrapez les lucioles avant la nuit. Clavier, souris ou doigt.
const canvas = document.querySelector("canvas")!;
const ctx = canvas.getContext("2d")!;
const score = document.querySelector("#score")!;
const best = document.querySelector("#best")!;
const panel = document.querySelector<HTMLElement>("#panel")!;
const title = document.querySelector("#title")!;

const DURATION = 45;
const keys = new Set<string>();
let width = 0, height = 0;
let player = { x: 0, y: 0, vx: 0, vy: 0 };
let target: { x: number; y: number } | null = null;
let flies: { x: number; y: number; angle: number; age: number }[] = [];
let sparks: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
let points = 0, left = 0, last = 0, playing = false;
let record = Number(localStorage.getItem("record") ?? 0);

function resize() {
  const scale = Math.min(devicePixelRatio, 2);
  width = innerWidth;
  height = innerHeight;
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}

const spawn = () =>
  flies.push({ x: 30 + Math.random() * (width - 60), y: 70 + Math.random() * (height - 110), angle: Math.random() * 7, age: 0 });

function start() {
  player = { x: width / 2, y: height / 2, vx: 0, vy: 0 };
  flies = [];
  for (let i = 0; i < 6; i++) spawn();
  points = 0;
  left = DURATION;
  playing = true;
  panel.hidden = true;
}

function end() {
  playing = false;
  record = Math.max(record, points);
  localStorage.setItem("record", String(record));
  title.textContent = points === record && points > 0 ? \`Record : \${points} lucioles\` : \`\${points} luciole\${points > 1 ? "s" : ""}\`;
  panel.hidden = false;
}

function update(dt: number) {
  const push = 1500;
  let ax = 0, ay = 0;
  if (keys.has("ArrowLeft") || keys.has("KeyA")) ax -= 1;
  if (keys.has("ArrowRight") || keys.has("KeyD")) ax += 1;
  if (keys.has("ArrowUp") || keys.has("KeyW")) ay -= 1;
  if (keys.has("ArrowDown") || keys.has("KeyS")) ay += 1;
  if (target && !ax && !ay) {
    const dx = target.x - player.x, dy = target.y - player.y, d = Math.hypot(dx, dy);
    if (d > 6) { ax = dx / d; ay = dy / d; }
  }
  const drag = Math.exp(-4 * dt);
  player.vx = (player.vx + ax * push * dt) * drag;
  player.vy = (player.vy + ay * push * dt) * drag;
  player.x = Math.min(width - 14, Math.max(14, player.x + player.vx * dt));
  player.y = Math.min(height - 14, Math.max(14, player.y + player.vy * dt));

  for (const f of flies) {
    f.age += dt;
    f.angle += (Math.random() - 0.5) * 6 * dt;
    f.x = Math.min(width - 12, Math.max(12, f.x + Math.cos(f.angle) * 42 * dt));
    f.y = Math.min(height - 12, Math.max(60, f.y + Math.sin(f.angle) * 42 * dt));
  }
  const caught = flies.filter((f) => Math.hypot(f.x - player.x, f.y - player.y) < 26);
  for (const f of caught) {
    points++;
    left = Math.min(DURATION, left + 0.6);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 7, v = 40 + Math.random() * 140;
      sparks.push({ x: f.x, y: f.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 });
    }
  }
  flies = flies.filter((f) => !caught.includes(f));
  while (flies.length < 6) spawn();
  for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt; }
  sparks = sparks.filter((s) => s.life > 0);
  left -= dt;
  if (left <= 0) end();
}

function glow(x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "transparent");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function draw(now: number) {
  const day = playing ? left / DURATION : 0.6;
  ctx.fillStyle = \`hsl(\${200 - 30 * day} 45% \${6 + 14 * day}%)\`;
  ctx.fillRect(0, 0, width, height);
  for (const f of flies) glow(f.x, f.y, 26 + 6 * Math.sin(now / 180 + f.angle), "rgb(255 214 110 / .9)");
  for (const s of sparks) { ctx.fillStyle = \`rgb(255 230 160 / \${s.life})\`; ctx.fillRect(s.x, s.y, 3, 3); }
  glow(player.x, player.y, 60, "rgb(150 220 255 / .25)");
  ctx.fillStyle = "#e9f6ff";
  ctx.beginPath();
  ctx.arc(player.x, player.y, 11, 0, 7);
  ctx.fill();
  if (playing) { ctx.fillStyle = "#ffd66e"; ctx.fillRect(0, 0, width * day, 4); }
  score.textContent = String(points);
  best.textContent = String(record);
}

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (playing) update(dt);
  draw(now);
  requestAnimationFrame(frame);
}

addEventListener("resize", resize);
addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code.startsWith("Arrow")) e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.code));
canvas.addEventListener("pointerdown", (e) => { target = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", (e) => { if (target) target = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener("pointerup", () => { target = null; });
document.querySelector("#play")!.addEventListener("click", start);
resize();
player.x = width / 2;
player.y = height * 0.75;
for (let i = 0; i < 6; i++) spawn();
requestAnimationFrame(frame);
`;

export const TEMPLATES: readonly ForgeTemplate[] = [
  {
    id: "site",
    name: "Site web",
    tagline: "Une page pour vous, un projet, une association",
    tech: "HTML · CSS · TypeScript",
    publishable: true,
    packages: [],
    ideas: [
      "Un site pour mon food truck : la carte, les emplacements de la semaine et mon numéro",
      "Mon portfolio de photographe, plein écran, avec trois séries d'images",
      "Une invitation de mariage avec programme, plan d'accès et compte à rebours",
    ],
    files: (title) => ({
      "index.html": page(
        title,
        `    <main>
      <h1>${escapeHtml(title)}</h1>
      <p class="lead">Une phrase pour dire ce que vous faites, et pour qui.</p>
      <a class="button" href="#suite">Découvrir</a>
      <section class="grid" id="suite">
        <article><h2>Première idée</h2><p>Ce que les gens viennent chercher ici, en deux lignes.</p></article>
        <article><h2>Deuxième idée</h2><p>Ce qui vous rend différent, avec un exemple concret.</p></article>
        <article><h2>Vous écrire</h2><p><a href="mailto:bonjour@example.com">bonjour@example.com</a></p></article>
      </section>
      <footer>© <span id="year"></span> ${escapeHtml(title)}</footer>
    </main>`,
        "./main.ts",
        title,
      ),
      "styles.css": SITE_CSS,
      "main.ts": `document.querySelector("#year")!.textContent = String(new Date().getFullYear());\n`,
      "package.json": webPackage("site"),
    }),
  },
  {
    id: "game",
    name: "Jeu",
    tagline: "Un petit jeu jouable au clavier et au doigt",
    tech: "Canvas · TypeScript",
    publishable: true,
    packages: [],
    ideas: [
      "Un jeu de plateforme où un chat saute de toit en toit la nuit",
      "Un casse-briques avec des bonus et dix niveaux",
      "Un jeu de mots quotidien à partager avec mes amis",
    ],
    files: (title) => ({
      "index.html": page(
        title,
        `    <canvas></canvas>
    <p class="hud"><span><b id="score">0</b> attrapées</span><span>record <b id="best">0</b></span></p>
    <div id="panel">
      <h1 id="title">${escapeHtml(title)}</h1>
      <p>Attrapez les lucioles avant la nuit. Flèches du clavier, ou glissez le doigt.</p>
      <button id="play" autofocus>Jouer</button>
    </div>`,
        "./game.ts",
        title,
      ),
      "styles.css": `:root { color-scheme: dark; font: 1rem/1.5 system-ui, sans-serif; }
body { margin: 0; overflow: hidden; background: #0b1a20; color: #e9f6ff; }
canvas { position: fixed; inset: 0; width: 100%; height: 100%; touch-action: none; }
.hud { position: fixed; inset: env(safe-area-inset-top) 0 auto; display: flex; justify-content: space-between; margin: 0; padding: 1rem 1.25rem; pointer-events: none; }
#panel { position: fixed; inset: 0; display: grid; place-content: center; justify-items: center; gap: .75rem; padding: 2rem; text-align: center; background: rgb(5 14 18 / .55); }
#panel[hidden] { display: none; }
h1 { margin: 0; font-size: clamp(2rem, 9vw, 4rem); line-height: 1; text-wrap: balance; }
#panel p { margin: 0; max-width: 24rem; color: #a9c3cd; }
button { margin-top: 1rem; padding: .85rem 2.5rem; border: 0; border-radius: .6rem; background: #ffd66e; color: #1b1605; font: 600 1.1rem system-ui, sans-serif; cursor: pointer; }
button:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
`,
      "game.ts": GAME_TS,
      "package.json": webPackage("jeu"),
    }),
  },
  {
    id: "react",
    name: "Application",
    tagline: "Un outil interactif qui garde vos données",
    tech: "React · TypeScript",
    publishable: true,
    packages: ["react", "react-dom"],
    ideas: [
      "Un suivi de budget en couple, avec catégories et graphique du mois",
      "Un minuteur de séances de sport avec mes enchaînements",
      "Un carnet de recettes avec recherche et liste de courses",
    ],
    files: (title) => ({
      "index.html": page(title, `    <div id="root"></div>`, "./main.tsx", title),
      "main.tsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
`,
      "App.tsx": `import { useEffect, useState, type FormEvent } from "react";

interface Task { id: string; text: string; done: boolean }

function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => JSON.parse(localStorage.getItem(key) ?? "null") ?? initial);
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, setValue] as const;
}

export function App() {
  const [tasks, setTasks] = useStored<Task[]>("taches", []);
  const [text, setText] = useState("");
  const left = tasks.filter((t) => !t.done).length;

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setTasks([{ id: crypto.randomUUID(), text: text.trim(), done: false }, ...tasks]);
    setText("");
  };

  return (
    <main>
      <h1>{${JSON.stringify(title)}}</h1>
      <p className="soft">{tasks.length === 0 ? "Ajoutez une première ligne." : left === 0 ? "Tout est fait." : \`Il en reste \${left}.\`}</p>
      <form onSubmit={add}>
        <input aria-label="Nouvelle ligne" placeholder="À faire…" value={text} onChange={(e) => setText(e.target.value)} />
        <button>Ajouter</button>
      </form>
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            <label>
              <input type="checkbox" checked={task.done} onChange={() => setTasks(tasks.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)))} />
              <span>{task.text}</span>
            </label>
            <button className="quiet" aria-label={\`Supprimer \${task.text}\`} onClick={() => setTasks(tasks.filter((t) => t.id !== task.id))}>Supprimer</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
`,
      "styles.css": `:root {
  color-scheme: light dark;
  --paper: light-dark(#f4f6f3, #141a18);
  --card: light-dark(#fff, #1d2522);
  --ink: light-dark(#17211d, #e8eee9);
  --soft: light-dark(#5b6a63, #9aaba2);
  --line: light-dark(#dbe2dc, #2e3934);
  --accent: light-dark(#1f6b4d, #7fd3ac);
  font: 1.0625rem/1.5 system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); }
main { max-width: 36rem; margin: auto; padding: clamp(1.25rem, 6vw, 4rem) 1.25rem; }
h1 { margin: 0; font-size: clamp(2rem, 8vw, 3rem); line-height: 1.05; letter-spacing: -.02em; }
.soft { color: var(--soft); }
form { display: flex; gap: .5rem; margin: 1.5rem 0; }
input:not([type]) { flex: 1; min-width: 0; padding: .8rem 1rem; border: 1px solid var(--line); border-radius: .6rem; background: var(--card); color: inherit; font: inherit; }
button { padding: .8rem 1.2rem; border: 0; border-radius: .6rem; background: var(--accent); color: var(--paper); font: inherit; font-weight: 600; cursor: pointer; }
ul { margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--line); }
label { flex: 1; display: flex; align-items: center; gap: .8rem; padding: .9rem 0; cursor: pointer; }
input[type="checkbox"] { width: 1.25rem; height: 1.25rem; accent-color: var(--accent); }
input:checked + span { color: var(--soft); text-decoration: line-through; }
.quiet { background: none; color: var(--soft); font-weight: 400; font-size: .9rem; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
`,
      "package.json": webPackage("application"),
    }),
  },
  {
    id: "server",
    name: "Serveur Bun",
    tagline: "Une API et sa base de données, dans votre machine",
    tech: "Bun · SQLite",
    publishable: false,
    packages: [],
    ideas: ["Une API de prise de rendez-vous avec une page d'administration", "Un livre d'or avec modération", "Un raccourcisseur de liens"],
    files: (title) => ({
      "server.ts": `import { Database } from "bun:sqlite";
import index from "./index.html";

const db = new Database("messages.sqlite", { create: true });
db.run("CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, author TEXT NOT NULL, text TEXT NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP)");

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  development: process.env.NODE_ENV !== "production",
  routes: {
    "/": index,
    "/api/messages": {
      GET: () => Response.json(db.query("SELECT * FROM messages ORDER BY id DESC LIMIT 50").all()),
      POST: async (req) => {
        const { author, text } = (await req.json()) as { author?: string; text?: string };
        if (!author?.trim() || !text?.trim()) return Response.json({ error: "Il manque le nom ou le message." }, { status: 400 });
        const row = db.query("INSERT INTO messages (author, text) VALUES (?, ?) RETURNING *").get(author.trim().slice(0, 60), text.trim().slice(0, 500));
        return Response.json(row, { status: 201 });
      },
    },
  },
});

console.log(\`Prêt sur \${server.url}\`);
`,
      "index.html": page(
        title,
        `    <main>
      <h1>${escapeHtml(title)}</h1>
      <form>
        <input name="author" placeholder="Votre nom" aria-label="Votre nom" required maxlength="60" />
        <input name="text" placeholder="Votre message" aria-label="Votre message" required maxlength="500" />
        <button>Envoyer</button>
      </form>
      <ul></ul>
    </main>`,
        "./client.ts",
        title,
      ),
      "client.ts": `interface Message { id: number; author: string; text: string; at: string }
const list = document.querySelector("ul")!;
const form = document.querySelector("form")!;

async function load() {
  const messages: Message[] = await (await fetch("api/messages")).json();
  list.replaceChildren(
    ...messages.map((m) => {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = m.author;
      item.append(name, " ", m.text);
      return item;
    }),
  );
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  await fetch("api/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
  form.reset();
  await load();
});
await load();
`,
      "styles.css": `:root { color-scheme: light dark; font: 1.05rem/1.5 system-ui, sans-serif; }
body { margin: 0; }
main { max-width: 40rem; margin: auto; padding: clamp(1.25rem, 6vw, 4rem) 1.25rem; }
h1 { font-size: clamp(2rem, 8vw, 3rem); line-height: 1.05; }
form { display: grid; gap: .6rem; }
input, button { padding: .8rem 1rem; border-radius: .5rem; border: 1px solid light-dark(#ccc, #444); font: inherit; }
button { border: 0; background: #2b5d8a; color: #fff; font-weight: 600; cursor: pointer; }
ul { padding: 0; list-style: none; }
li { padding: .8rem 0; border-bottom: 1px solid light-dark(#ddd, #333); }
`,
      "package.json": `${JSON.stringify({ name: "serveur", private: true, type: "module", scripts: { dev: "bun --hot server.ts", start: "NODE_ENV=production bun server.ts" } }, null, 2)}\n`,
      ".gitignore": "node_modules/\n*.sqlite*\n.env\n.env.*\n!.env.example\n*.log\n.DS_Store\n",
    }),
  },
  {
    id: "node",
    name: "Serveur Node",
    tagline: "Un serveur HTTP sans aucune dépendance",
    tech: "Node.js",
    publishable: false,
    packages: [],
    ideas: ["Un proxy qui résume les actualités d'un flux RSS", "Une API météo avec cache", "Un tableau de bord de l'état de la machine"],
    files: (title) => ({
      "server.js": `import { createServer } from "node:http";
import os from "node:os";

const page = \`<!doctype html>
<html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escapeHtml(title).replace(/`|\$\{/g, "")}</title>
<style>:root{color-scheme:light dark;font:1.1rem/1.5 system-ui}body{max-width:36rem;margin:12vh auto;padding:0 1.25rem}h1{font-size:2.5rem;line-height:1.1}dt{opacity:.7}dd{margin:0 0 1rem;font-size:1.5rem;font-variant-numeric:tabular-nums}</style>
<h1>${escapeHtml(title).replace(/`|\$\{/g, "")}</h1><dl></dl>
<script type="module">
const show = async () => {
  const s = await (await fetch("api/etat")).json();
  document.querySelector("dl").innerHTML = Object.entries(s).map(([k, v]) => "<dt>" + k + "</dt><dd>" + v + "</dd>").join("");
};
show(); setInterval(show, 2000);
</script></html>\`;

const server = createServer((req, res) => {
  if (req.url === "/api/etat") {
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({
      "Version de Node": process.version,
      "Allumé depuis": \`\${Math.round(os.uptime())} s\`,
      "Mémoire libre": \`\${Math.round(os.freemem() / 1048576)} Mo\`,
    }));
  } else {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(page);
  }
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => console.log(\`Prêt sur http://localhost:\${port}\`));
`,
      "package.json": `${JSON.stringify({ name: "serveur-node", private: true, type: "module", scripts: { dev: "node --watch server.js", start: "node server.js" } }, null, 2)}\n`,
    }),
  },
  {
    id: "blank",
    name: "Page blanche",
    tagline: "Presque rien, pour partir d'une idée",
    tech: "HTML · TypeScript",
    publishable: true,
    packages: [],
    ideas: [],
    files: (title) => ({
      "index.html": page(title, `    <main><h1>${escapeHtml(title)}</h1></main>`, "./main.ts", title),
      "styles.css": `:root { color-scheme: light dark; font: 1.05rem/1.5 system-ui, sans-serif; }\nbody { margin: 0; }\nmain { padding: clamp(1.25rem, 6vw, 4rem); }\n`,
      "main.ts": "export {};\n",
      "package.json": webPackage("app"),
    }),
  },
];

export const templateById = (id: string): ForgeTemplate => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES.at(-1)!;

/** Which starting point suits a request, when the person did not choose. */
export function guessTemplate(prompt: string): TemplateId {
  const p = prompt.toLowerCase();
  if (/\b(jeu|game|casse-briques|plateforme|puzzle|snake|tetris|quiz)\b/.test(p)) return "game";
  if (/\bnode(\.?js)?\b/.test(p) && /\b(api|serveur|server|backend)\b/.test(p)) return "node";
  if (/\b(api|serveur|server|backend|base de données|sqlite|websocket)\b/.test(p)) return "server";
  if (/\b(site|portfolio|vitrine|landing|page web|invitation|cv|blog)\b/.test(p)) return "site";
  return "react";
}

/** A short name taken from a request: "Un suivi de budget en couple, avec…" → "Suivi de budget en couple". */
export function titleFromPrompt(prompt: string): string {
  const first = prompt.trim().split(/[\n.,:;!?(]/)[0]!.trim();
  const bare = first
    .replace(/^(s'il te pla[iî]t|stp|salut|bonjour)\s+/i, "")
    .replace(/^(je (veux|voudrais|souhaite)|j'aimerais|peux-tu|il me faut)?\s*(faire|créer?|crée|fais|construis|génère|make|build|create|cr[eé]e[rz]?)?(-moi| me| moi)?\s*(un|une|des|mon|ma|mes|le|la|les|a|an|the)\s+/i, "");
  const words = (bare || first).split(/\s+/);
  let title = "";
  for (const w of words) {
    if ((title + w).length > 34) break;
    title += (title ? " " : "") + w;
  }
  title = title.replace(/\s+(de|du|des|d'|pour|avec|à|et|qui|où|en|sur|the|with|for|of|and)$/i, "");
  if (!title) return "Nouvelle app";
  return title[0]!.toUpperCase() + title.slice(1);
}
