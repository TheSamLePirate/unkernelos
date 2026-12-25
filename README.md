<img src="assets/icon.svg" width="64" height="64" alt="unkernelOS">

# unkernelOS

Full Graphical, **100% Moddable & Reactive** Linux Operating System & AI Coding Studio in the browser, powered by **[pithings/unkernel](https://github.com/pithings/unkernel)**, **Bun**, **TypeScript**, **Effect-TS**, **React 19**, **Tailwind CSS v4**, **Three.js WebGPU**, and **Rust/WASM**.

Describe an app, watch an AI build it on a real Linux inside your browser tab, and publish it to GitHub Pages. No server of ours, nothing to install; it also works on a phone.

## Forge: from an idea to a published app

1. Write what you want on the home screen (or start from a template: website, game, React, Bun server with SQLite, Node, blank; or import a GitHub repository).
2. Claude Code or Pi works in the project with your own account. The preview updates as it goes; **Montrer** lets you point at an element, and an error in the app comes with a **Réparer** button. Every turn is saved as a version you can go back to.
3. **Publier** builds the app, looks for secrets, pushes the history to your repository and puts the site on GitHub Pages, then waits until it answers. Server apps are pushed as code only, because Pages serves static files.

You need a Claude account (or a key for Anthropic, OpenAI, Gemini or OpenRouter through Pi) and a GitHub account. Both sign-ins happen in the app. Credentials stay in this browser's storage; Forge does not hand the GitHub token to the coding agent, but the agent runs without asking and with full rights in the VM, where terminals have it (`~/.unkernelos_env`): treat it as able to read it. Previews run on the site's own origin with their own `localStorage`: this protects from accidents, not from hostile code, so Forge asks before it runs a repository that is not yours.

## Features

- **Real Linux 7.x kernel in WebAssembly** ([unkernel 0.3](https://github.com/pithings/unkernel)): aarch64 JIT, SMP on web workers, compressed swap (zram/zswap), suspend and resume across page reloads, and a persistent ext4 disk in the browser (OPFS, or IndexedDB where OPFS is missing). Terminals survive a reload.
- **Performance profiles**: Automatique, Économe, Équilibré, Performance, Maximum. One choice sizes memory, processors, swap and visual effects for the device; every value can still be set by hand.
- **Linux graphical apps** in ordinary windows (Wayland), OpenGL, Vulkan and VA-API video decoding on your GPU through WebGL2, WebGPU and WebCodecs. The catalogue installs Firefox, Chromium, Zed, GIMP, Inkscape, LibreOffice, games, databases, a local AI model and more in one click; most come from Debian's mirrors through the relay, so a large app takes several minutes.
- **Devices**: sound out and in, camera, and USB, serial and Bluetooth devices where the browser offers them. The browser asks you before Linux gets the microphone, the camera or a device.
- **Network**: direct `fetch` for sites that allow it, a Wisp proxy for the rest, and optional Tailscale. See [Network and privacy](#network-and-privacy).
- **Debian 13 and Alpine 3.24**, read on demand (over HTTP ranges, or in 1 MB parts on a static host, see `scripts/split-image.ts`), with `git`, `gh`, `python3` (numpy, matplotlib), `node`, `bun`, `rustc`/`cargo`, `gcc`, `ocaml`, `microML`, `sqlite3`, Claude Code, Pi and T3 Code already there.
- **Works offline**: the parts of Linux already used stay on the device, with the tools Forge needs (about 180 MB, less on a mobile plan), so it starts again and new projects run without a connection. Réglages > Stockage downloads the rest (about 1 GB). The copy is downloaded again only when the image itself changes.
- **3D Spatial WebGPU Desktop (Three.js TSL)**:
  - Real interactive double-sided OS windows, Super Dock, Taskbar & Global Menu floating in 3D space.
  - 6 cinematic 3D worlds (Ocean Sunset, Alpine Fjord, NASA 4K Earth Orbit with Volumetric Rayleigh+Mie Atmosphere, Jupiter Orbit, Lunar Horizon & Earthrise, Aurora Borealis) + sharp 4K Poly Haven HDRIs + ZQSD/Arrows/Mouse/Trackpad/Touch controls + 5 spatial layouts (`curved-cockpit`, `spatial-grid`, `compiz-cube`, `studio-desk`, `gallery-ring`).
- **Complete OS Modding Engine & 16 OS Variants**:
  - Transform the entire desktop paradigm in 1 click: Windows 95 → XP → 11, Linux XFCE / GNOME / KDE Plasma / Compiz / Hyprland, macOS Sequoia / Aqua / iOS SpringBoard / visionOS, Cyberpunk, Swiss Minimal.
  - 14 window decorators, full Window FX (`spring`/`genie`/`zoom`/`flip3d`/`fade`, Wobbly, Burn, Hover Tilt 3D, Chroma), Eye-Candy Engine (Spotlight, Trails, 60fps Particles, Night Shift, 6 Color Profiles, 5 WebAudio Sound Packs, 4 Hot Corners), Dock Pro, and AAA Unified Settings Panel.
- **Reactive Real-Time Data Engine & Injectable Surfaces**:
  - **Programmable Data Sources**: run `sh`, `python3`, `bun`, `node` inside Linux, fetch Internet APIs (`http`), or run unrestricted browser `js` to feed the live Signal Bus (`sys.cpu`, `sys.gpu`, `sys.ram`, `sys.disk`, `sys.procs`, `agent.tokens`, `time.daylight`, `weather.*`, `custom.*`).
  - **20-Float Live WGSL Shader Uniforms** (`u.cpu..u.custom3`) + `:root` `--sig-*` CSS custom properties + live expression bindings (`lerpColor`, `mapRange`, `clamp`, `hsl`) + unrestricted JS controllers (`onTick`).
  - **Injectable HTML, Iframe & 60fps Canvas Surfaces** mountable on 7 OS slots: `wallpaper`, `desktop`, `overlay`, `topbar`, `dock`, `titlebar`, and `3d-panel`.
  - Full Mod Pack v3 `.json` export/import covering all static + reactive mods & surfaces.
- **Agent-Native OS API (`osctl` + MCP Server `osctl mcp` + Auto-Installed Guest Skills)**:
  - Automatically syncs `~/CLAUDE.md`, `~/AGENTS.md`, `~/.claude.json` MCP config, and 3 dedicated **Agent Skills** (`unkernelos-modding`, `unkernelos-reactive-mods`, `unkernelos-os-control`) into `~/.claude/skills/`, `~/.pi/agent/skills/`, and `~/.agents/skills/`.
- **WebGPU Acceleration & Rust Rune Liquid Metal**:
  - WebGPU Kitty Terminal, `/dev/fb0` Presenter (Crisp/Smooth/CRT), Live WGSL Wallpaper Engine, Guest 3D GL (`virgl.wasm`), Wayland Compositor (`wland`), and Rust WASM Liquid Metal Telemetry app.

## Quick Start

```bash
bun install
bun run dev
# Open http://localhost:3080 (requires Chrome/Edge 137+, Firefox 153+, or Safari 27+ for JSPI)
```

Useful query parameters: `?app=forge&prompt=…` (fills the idea in, never sends it), `?distro=alpine`, `?cpus=2`, `?mem=1024`, `?wisp=wss://…`, `?safe=1`.

### Tests

```bash
bun run typecheck
bun run test
```

### Production Build & Server

```bash
bun run build
bun run start                   # Serves dist/ + Range /distros/*.erofs + COOP/COEP headers on :3080
```

### Your own copy on GitHub Pages

`.github/workflows/deploy-pages.yml` builds the Debian image (about 1 GB, cached), checks it by booting it in unkernel, and deploys the site. Set the repository variable `VITE_WISP_URL` to use your own proxy.

## Network and privacy

A browser page cannot open TCP connections. Sites that allow cross-origin requests (npm, PyPI, the GitHub and Anthropic APIs) are reached directly. Everything else, `apt` and `git clone` included, goes through a [Wisp](https://github.com/MercuryWorkshop/wisp-protocol) proxy. A proxy sees which hosts and ports you reach, not the content of HTTPS connections. **Réglages → Réseau** accepts your own proxy, and the macOS companion runs one locally.

- **On the public site**, two proxies are contacted together and the first to answer is used: the project's own relay, and `wisp.mercurywork.shop` as a fallback. The project's relay reaches ports 80, 443 and 9418 only (web, `git clone` over HTTPS, `git://`), so no SSH on port 22. For GitHub over SSH, use `ssh.github.com` on port 443.
- **In your own copy**, the default is `wisp.mercurywork.shop` alone: a public service run by a third party, with no guarantee that it stays up. Set `VITE_WISP_URL` to change it; several proxies are separated by commas.

## Horizon desktop

Horizon est l’interface principale : applications centrales, ailes vivantes, tiroirs de contexte persistants et actions agent limitées à une session. Voir [le guide Horizon](docs/horizon.md) pour les gestes, la reprise, les capacités exposées et les vérifications.

Les bureaux et variantes classiques restent disponibles dans Réglages et Mod Studio, avec bascule sans fermeture des apps. Thèmes, fonds, widgets et mods CSS fonctionnent aussi dans Horizon.

Dans **Studio de preuves → Récit → Vocabulaire du récit**, ajoutez ou modifiez les définitions des symboles sans écrire les commentaires à la main. La lecture usuelle et la définition rigoureuse sont conservées dans le fichier Poule ; les paramètres s’insèrent avec `{x}`, `{n}`, etc. Le récit se met à jour dès l’enregistrement. Les formules vérifiées restent inchangées.

L’exemple **L’être nécessaire · la contingence** contient l’argument principal, six lemmes, les définitions modales et leurs récits. Les hypothèses de raison suffisante et d’extériorité sont explicites : voir [la présentation de la formalisation](docs/necessary-being.md).

**Contingence · critique et contre-modèles** ajoute dix théorèmes et leurs récits : deux mondes habités sans être nécessaire montrent pourquoi la contingence seule ne suffit pas. Deux scénarios isolent le rôle de la raison suffisante et de l'extériorité, en conservant la validité conditionnelle de l'argument complet.

Sonora est le lecteur MP3 intégré avec dock play/pause et commandes agent. Voir [le lecteur](docs/sonora.md) et [le SDK d’applications Bun/Node/Rust](docs/app-sdk.md). Les applications compatibles partagent leur contexte et leurs actions par défaut.

## Companion macOS Rust : Wisp local, MCP et CLI

`bun run companion:build` produit `.cache/companion/unkernelOS Companion.app`, avec l’OS et Alpine/Debian embarqués. L’interface native Rune ouvre l’OS dans votre navigateur ; le service Wisp et la passerelle agents restent dans la barre de menus.

Le même binaire expose toute l’API en **MCP stdio/HTTP et CLI JSON** : `sessions`, `schema`, `call <méthode> --params '<JSON>'` et `--stdin`. Les appels externes conservent les permissions et l’historique de l’OS. Voir [companion/README.md](companion/README.md) pour les commandes, la configuration MCP, les limites et la migration du stockage vers l’origine locale.
