# Contributing

Thanks for your interest in improving Cloudflare Tunnel Manager!

## Project layout

```
server/   Fastify + TypeScript backend (API, cloudflared supervisor)
web/      Vite + React + Tailwind + shadcn/ui frontend
Dockerfile, docker-compose.yml   packaging
```

## Prerequisites

- Node.js 20+ (22 recommended)
- Docker (for building/running the container)

## Local development

Backend:

```bash
cd server
npm install
DATA_DIR=./.data NODE_ENV=development npm run dev
```

Frontend (in a second terminal):

```bash
cd web
npm install
npm run dev   # http://localhost:5173, proxies /api to :6374
```

## Before opening a PR

Run the same checks CI runs, in each package you touched:

```bash
npm run format:check   # prettier
npm run lint           # eslint
npm run typecheck      # tsc --noEmit
npm run build
```

Auto-format with `npm run format`.

Build the container to sanity-check packaging:

```bash
docker build -t cf-tunnel-manager:dev .
```

## Guidelines

- Keep changes focused; one logical change per PR.
- Match the existing code style (Prettier config is in the repo).
- Add/adjust documentation (README) when behavior changes.
- Do not commit secrets, `cert.pem`, or anything from `/data`.
- By contributing you agree your contributions are licensed under the MIT
  License.

## Reporting bugs / requesting features

Use the GitHub issue templates. For security issues, see
[SECURITY.md](./SECURITY.md) — please do **not** open a public issue.
