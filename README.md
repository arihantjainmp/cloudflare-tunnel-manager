# Cloudflare Tunnel Manager

[![CI](https://github.com/arihantjainmp/cloudflare-tunnel-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/arihantjainmp/cloudflare-tunnel-manager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
![Platforms](https://img.shields.io/badge/arch-amd64%20%7C%20arm64-informational)

A single Docker container that runs a management UI **and** the `cloudflared`
daemon. It discovers your other Docker containers, and lets you map a
`container:port` to a public `subdomain.example.com` in a couple of clicks —
creating the tunnel ingress rule and the DNS record for you.

> Not affiliated with Cloudflare, Inc.

- **Two modes** — **Persistent** (custom subdomains on your own domain) or
  **Quick** (no login, random `*.trycloudflare.com` URLs).
- **One tunnel, many mappings** — in Persistent mode a single locally-managed
  tunnel serves all your hostnames via ingress rules.
- **In-app Cloudflare login** — the setup wizard walks you through authorizing
  your account; no manual cert wrangling.
- **Container discovery (optional)** — mount the Docker socket to pick
  containers and ports from a list, with reachability warnings.
- **Works without the socket too** — omit it and the UI switches to manual
  host/port entry. Everything else is identical.
- **Good UX** — clean React + shadcn/ui interface, live tunnel status and
  `cloudflared` log streaming.
 - **Cross-platform** — Linux, macOS (Docker Desktop) and Windows (WSL2);
   multi-arch image (`amd64` + `arm64`).

---

## Screenshots

> Add your own screenshots to `docs/screenshots/` and they'll render below.
> Suggested captures: the setup wizard (mode selection), the dashboard with
> live logs, and the mappings table with the "Add mapping" dialog.

|              Setup wizard              |              Dashboard              |               Mappings               |
| :------------------------------------: | :---------------------------------: | :----------------------------------: |
| ![Setup](docs/screenshots/setup.png)   | ![Dashboard](docs/screenshots/dashboard.png) | ![Mappings](docs/screenshots/mappings.png) |

---

## Quick start

```bash
docker run -d \
  --name cf-tunnel-manager \
  -p 6374:6374 \
  --network my-app-net \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v cf-tunnel-data:/data \
  ghcr.io/arihantjainmp/cloudflare-tunnel-manager:latest
```

Then open <http://localhost:6374> and follow the setup wizard:

1. **Choose a mode** — Persistent (custom domain, requires Cloudflare login) or
   Quick (no login, random URLs).
2. **Persistent only:** **Connect Cloudflare** (click the authorization link,
   log in, pick your zone) and **Create tunnel** (root domain + tunnel name).
3. **Admin account** — set a username and password to protect the UI.

Now add a mapping: pick a container + port (or type them). In Persistent mode
you enter a subdomain and it's live at `https://subdomain.example.com`; in Quick
mode a random `https://<random>.trycloudflare.com` URL appears once connected.

## Docker Compose

Two example compose files are included:

```bash
# Full setup (discovery via Docker socket, Persistent or Quick mode)
docker compose up -d

# Minimal Quick mode: no Cloudflare login, no Docker socket (manual mode)
docker compose -f docker-compose.quick.yml up -d
```

Edit the `image:` and `networks:` values to match your environment. Compose is
optional — the `docker run` commands above work equally well. It's most useful
when you need to attach the manager to **multiple** Docker networks.

## Tunnel modes

| | **Persistent** | **Quick** |
| --- | --- | --- |
| Cloudflare login | Required (in-app) | Not needed |
| URL | `subdomain.yourdomain.com` (you choose) | random `*.trycloudflare.com` |
| Stable across restarts | ✅ | ❌ (new URL each start) |
| Multiple mappings | one tunnel, many ingress rules | one process per mapping |
| Best for | production / real use | quick sharing & testing (rate-limited) |

You can switch modes any time in **Settings** — note this stops all tunnels and
**removes existing mappings**, since the two URL models are incompatible.

### Minimal run (manual mode, no discovery)

Drop the socket mount to run without container discovery:

```bash
docker run -d \
  --name cf-tunnel-manager \
  -p 6374:6374 \
  --network my-app-net \
  -v cf-tunnel-data:/data \
  ghcr.io/arihantjainmp/cloudflare-tunnel-manager:latest
```

In manual mode you type the target host (container name or IP) and port
yourself when creating a mapping. The tunnel, DNS, and everything else work
exactly the same.

---

## Networking: how the tunnel reaches your containers

`cloudflared` runs **inside this container**, so it must be on the same Docker
network as your targets to reach them by name.

- **One target network** → use `--network my-app-net` as shown above.
- **Multiple target networks** → either connect them after starting:

  ```bash
  docker network connect another-net cf-tunnel-manager
  ```

  or use the [`docker-compose.yml`](./docker-compose.yml) which lists all
  networks declaratively.

If the socket is mounted, the UI **warns you** when a chosen container isn't on
a shared network and shows the exact `docker network connect` command to fix
it.

---

## Volumes

| Mount | Purpose | Required |
| ----- | ------- | -------- |
| `-v cf-tunnel-data:/data` | SQLite DB, `cert.pem`, tunnel credentials, `config.yml`, session secret | Yes |
| `-v /var/run/docker.sock:/var/run/docker.sock:ro` | Container discovery + reachability checks | Optional |

Everything persistent lives in `/data`, so your tunnel and mappings survive
restarts and upgrades.

---

## Platform notes

### Linux
Works out of the box. Socket is at `/var/run/docker.sock`.

### macOS (Docker Desktop)
Docker Desktop runs a Linux VM; the `docker run` command above works
unchanged. Container-to-container networking happens inside the VM.

- **Colima / rootless / Podman**: the socket path differs. Point the mount at
  your socket, e.g. `-v $HOME/.colima/default/docker.sock:/var/run/docker.sock:ro`.

### Windows (WSL2)
Use Docker Desktop with the **WSL2 backend** and run the command from a **WSL2
shell** (Ubuntu, etc.), where the socket is available at
`/var/run/docker.sock`:

```bash
docker run -d --name cf-tunnel-manager \
  -p 6374:6374 --network my-app-net \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v cf-tunnel-data:/data \
  ghcr.io/arihantjainmp/cloudflare-tunnel-manager:latest
```

From **PowerShell**, socket-path parsing can be awkward — prefix with an extra
slash (`-v //var/run/docker.sock:/var/run/docker.sock:ro`) or simply omit the
socket mount to run in manual mode.

---

## Configuration (environment variables)

| Variable | Default | Description |
| -------- | ------- | ----------- |
| `PORT` | `6374` | UI/API port |
| `DATA_DIR` | `/data` | Persistent state directory |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker socket path |
| `CLOUDFLARED_BIN` | `cloudflared` | Path to the cloudflared binary |
| `SESSION_SECRET` | auto-generated in `/data` | Override the session signing secret |
| `COOKIE_SECURE` | `false` | Mark the session cookie `Secure` (set `true` behind HTTPS) |
| `TRUST_PROXY` | `true` | Trust `X-Forwarded-*` headers (behind a proxy/tunnel) |
| `LOG_LEVEL` | `info` | `fatal`/`error`/`warn`/`info`/`debug`/`trace` |
| `HOST` | `0.0.0.0` | Bind address |

The image also exposes a `HEALTHCHECK` (hits `/api/health`), runs under `tini`
for correct signal handling, and supports pinning the bundled cloudflared via
the `CLOUDFLARED_VERSION` build arg.

---

## Building from source

Local single-arch build:

```bash
docker build -t cf-tunnel-manager:local .
```

Multi-arch build & push (requires `docker buildx`):

```bash
docker buildx create --use --name cftm 2>/dev/null || docker buildx use cftm
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t ghcr.io/arihantjainmp/cloudflare-tunnel-manager:latest \
  --push .
```

### Project layout

```
.
├── server/          Fastify + TypeScript backend (API, cloudflared supervisor)
│   └── src/
│       ├── index.ts            server bootstrap + static UI + SPA fallback
│       ├── config.ts           env/config + session secret
│       ├── db.ts               SQLite schema + repositories
│       ├── auth.ts             JWT-cookie auth guard
│       ├── routes/             auth, setup, capabilities, containers, mappings, tunnel
│       └── services/           docker (discovery), cloudflared (supervisor), tunnel-config
├── web/             Vite + React + Tailwind + shadcn/ui frontend
│   └── src/
│       ├── pages/              Login, Setup wizard, Dashboard, Mappings, Containers
│       ├── components/         Layout, AddMappingDialog, ui/ primitives
│       └── lib/                api client + helpers
├── Dockerfile       Multi-stage, multi-arch, bundles cloudflared
└── docker-compose.yml  Optional convenience deployment
```

---

## How it works

- The backend supervises `cloudflared tunnel run` as a child process,
  restarting it with backoff on failure and streaming its logs to the UI over
  Server-Sent Events.
- Each mapping is a row in SQLite. On change, the backend regenerates
  `/data/config.yml` (ingress rules + a `http_status:404` catch-all), creates
  the DNS route via `cloudflared tunnel route dns`, and reloads the tunnel.
- The Cloudflare origin certificate (`cert.pem`) and per-tunnel credentials are
  stored in `/data`, obtained through the in-app `cloudflared tunnel login`
  flow.

## Cleanup & lifecycle

The app is careful not to destroy stable Persistent setups on routine restarts,
while giving you thorough cleanup on explicit teardown:

| Action | What happens |
| ------ | ------------ |
| **Container exit / Stop** | Only stops processes. Persistent tunnel + DNS are **preserved** across restarts. Quick tunnels are killed and auto-reclaimed by Cloudflare. |
| **Delete a mapping** (persistent) | Removes the ingress rule **and deletes its DNS CNAME** from Cloudflare. |
| **Delete a mapping** (quick) | Stops that quick tunnel's process. |
| **Settings → Delete tunnel** | Deletes **all DNS records** + the **tunnel** from Cloudflare and clears every mapping. Keeps your Cloudflare login (`cert.pem`) so you can recreate a tunnel. |
| **Settings → Switch mode** (from persistent) | Runs the full "Delete tunnel" cleanup before switching. |

DNS/tunnel deletion reuses the zone-scoped token already embedded in
`cert.pem` (created during Cloudflare login) — no extra API token needed.

> Cleanup on teardown is **best-effort** and runs on graceful `SIGTERM` or
> explicit UI actions. A hard `docker kill` / crash (`SIGKILL`) can't run
> cleanup, and large deletions may need a longer stop grace period
> (`docker stop -t 30 cf-tunnel-manager`).

## Troubleshooting

**`failed to request quick Tunnel: ... x509: certificate signed by unknown
authority`** — your network (often a corporate VPN or Cloudflare WARP / Zero
Trust) is doing TLS inspection and re-signing HTTPS with a private root CA that
the container doesn't trust. Mount your corporate root CA and it'll be picked up:

```bash
-v /path/to/corp-root.crt:/usr/local/share/ca-certificates/corp-root.crt:ro
```

(then restart the container). The same applies to the Persistent tunnel's
connection to Cloudflare.

## Security notes

- The UI is protected by a username/password login (bcrypt-hashed) with
  rate-limited login attempts and hardened HTTP headers.
- Mount the Docker socket **read-only** (`:ro`) — the app only reads metadata.
- For internet-facing deployments, serve over HTTPS with `COOKIE_SECURE=true`
  and consider putting the UI behind Cloudflare Access.
- See [SECURITY.md](./SECURITY.md) to report vulnerabilities.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for the dev
setup and the checks CI runs. Please also read the
[Code of Conduct](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE). This project is not affiliated with or endorsed by
Cloudflare, Inc. "Cloudflare" and "cloudflared" are trademarks of Cloudflare,
Inc.
