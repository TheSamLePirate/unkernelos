# Déployer votre copie

Tout tient sur GitHub Pages, gratuitement.

## Mettre en ligne

1. Copiez le dépôt sur votre compte (« Fork »).
2. **Settings → Pages → Source : GitHub Actions**.
3. Onglet **Actions** : autorisez les workflows, puis lancez « Deploy unkernelOS to GitHub Pages ».

Ensuite, chaque envoi sur `main` redéploie. Comptez trois minutes quand l'image Linux est déjà en cache, bien plus la première fois.

### Ce que fait le workflow

[`deploy-pages.yml`](../.github/workflows/deploy-pages.yml), sur une machine arm64 :

1. vérifie les types et lance les tests ;
2. construit l'image Debian, ou la reprend du cache, puis **la démarre dans unkernel** pour contrôler les outils ;
3. construit la démo Rust et le site ;
4. découpe l'image en morceaux de 1 Mo (`split-image.ts`) : GitHub Pages met jusqu'à 30 secondes à répondre pour un fichier de 950 Mo que personne n'a demandé récemment ;
5. joue un démarrage et les modèles de Forge pour noter les morceaux à envoyer en premier (`record-start.ts`) ;
6. publie.

L'image est reconstruite quand changent `build-debian-dev.sh`, `install-microml.sh`, `install-t3code.sh` ou `bun.lock`. Elle prend alors les dernières versions de Node, Bun, Claude Code, Pi et T3 Code, et les visiteurs retéléchargent leur copie hors connexion.

**La taille compte.** Le site fait environ 994 Mo et GitHub annonce une limite de 1 Go. Le workflow avertit au-delà de 1000 Mo, sans échouer. Pour ajouter un outil, préférez le Catalogue à l'image.

### Variables

| Variable | Où | Rôle | Défaut |
|---|---|---|---|
| `VITE_WISP_URL` | variable du dépôt GitHub | relais réseau, séparés par des virgules | `wss://wisp.mercurywork.shop/` |
| `VITE_BASE_PATH` | construction | dossier du site ; le workflow met `/<dépôt>/` | `/` |
| `PORT` | `dev`, `start` | port local | 3080 |
| `UNKERNEL_CACHE_DIR` | scripts, serveur | images de base | `.cache/distros` |

## Un relais réseau à vous

Sans réglage, votre copie utilise un relais public tenu par des tiers, lent et sans garantie. Un petit serveur suffit pour en avoir un meilleur. Depuis un Mac en France, celui du projet donne 4,1 Mo/s contre 0,5, et répond en 61 ms contre 570.

Il vous faut un serveur avec Docker, les ports 80 et 443 ouverts, et un nom de domaine qui pointe dessus.

`compose.yml`

```yaml
name: wisp
services:
  wisp:
    image: ghcr.io/thesamlepirate/black-hole-gpu:rooms-96cf7e8-77.1@sha256:0c70f9b7d921d85aa206dc25a73e5591ac0dfbc196056e96851a57e6dfd523b6
    command: ["bun", "server/wisp-main.ts"]
    user: bun
    ports: ["127.0.0.1:3002:3002"]
    environment:
      PORT: "3002"
      WISP_ORIGINS: "https://votre-compte.github.io"   # les sites qui ont le droit de s'en servir
      WISP_MAX_CLIENTS: "256"
      WISP_MAX_PER_IP: "16"
      WISP_TCP_PORTS: "80,443,9418"
      WISP_IP_BYTES_PER_SEC: "6291456"                  # 6 Mio/s par visiteur
      WISP_GLOBAL_BYTES_PER_SEC: "10485760"             # sous le débit de votre serveur
    read_only: true
    tmpfs: ["/tmp"]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    restart: unless-stopped
  caddy:
    image: caddy:2.11.9-alpine
    network_mode: host          # pour voir la vraie adresse des visiteurs
    volumes: ["./Caddyfile:/etc/caddy/Caddyfile:ro", "./caddy-data:/data"]
    read_only: true
    tmpfs: ["/tmp", "/config"]
    cap_drop: [ALL]
    cap_add: [NET_BIND_SERVICE]
    security_opt: ["no-new-privileges:true"]
    restart: unless-stopped
```

`Caddyfile`

```
relais.example.org {
	reverse_proxy 127.0.0.1:3002 {
		header_up X-Real-IP {remote_host}
	}
}
```

```bash
mkdir caddy-data && sudo chown root:root caddy-data   # Caddy tourne sans privilèges
sudo docker compose up -d
curl https://relais.example.org/health
```

Puis, dans votre dépôt : `gh variable set VITE_WISP_URL --body "wss://relais.example.org/"`, et redéployez. Avec plusieurs adresses, unkernel les contacte toutes et garde la première qui répond : c'est un secours automatique, pas un ordre de préférence.

**À savoir avant d'ouvrir un relais :**

- Le trafic de vos visiteurs sort par **votre** adresse IP. Vous en répondez auprès de votre hébergeur.
- `WISP_ORIGINS` arrête les autres sites, pas un script, qui peut mentir sur son origine. Les plafonds sont la vraie protection.
- Gardez fermés le port 22 et ceux du courrier. Le relais refuse toujours 25, 465, 587 et 2525, ainsi que les réseaux privés.
- L'image contient aussi les serveurs d'un autre projet du même auteur ; seul le relais est lancé.

## Un domaine à part

Sur `votre-compte.github.io/unkernelos/`, unkernelOS partage son adresse avec **tous vos autres sites GitHub Pages**. Le navigateur leur donne le même stockage : une app publiée avec le même compte peut lire les clés enregistrées ici.

Pour séparer, donnez au dépôt un domaine à lui (**Settings → Pages → Custom domain**) et mettez `VITE_BASE_PATH` à `/` dans le workflow. Attention : une nouvelle adresse est un nouveau stockage. Chacun doit [sauvegarder](linux.md#sauvegarder) puis restaurer sa machine.

## Ailleurs que GitHub Pages

N'importe quel hébergeur statique convient, en HTTPS. S'il accepte les en-têtes, envoyez `Cross-Origin-Opener-Policy: same-origin` et `Cross-Origin-Embedder-Policy: credentialless` : la première visite n'aura plus à se recharger. S'il répond vite aux lectures partielles, l'image n'a pas besoin d'être découpée.

`bun run build && bun run start` sert le tout depuis un serveur à vous, derrière un proxy HTTPS.
