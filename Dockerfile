# syntax=docker/dockerfile:1

##########################################################################
# Stage 1: build the React web UI
##########################################################################
FROM node:26-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm ci
COPY web/ ./
RUN npm run build

##########################################################################
# Stage 2: build the server (compiles native better-sqlite3)
##########################################################################
FROM node:26-bookworm AS server
WORKDIR /srv
# Build tools for native modules (better-sqlite3)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY server/package.json server/package-lock.json* ./
RUN npm ci
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build
# Drop dev dependencies for the runtime image
RUN npm prune --omit=dev

##########################################################################
# Stage 3: runtime image
##########################################################################
FROM node:26-bookworm-slim AS runtime

# TARGETARCH is provided automatically by buildx (amd64 / arm64).
ARG TARGETARCH
# Pin a cloudflared version for reproducible builds, or leave "latest".
ARG CLOUDFLARED_VERSION=latest

# OCI image metadata
LABEL org.opencontainers.image.title="Cloudflare Tunnel Manager" \
      org.opencontainers.image.description="Single-container UI to manage Cloudflare tunnels and map container ports to subdomains." \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/arihantjainmp/cloudflare-tunnel-manager"

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl tini \
    && rm -rf /var/lib/apt/lists/*

# Install the cloudflared binary for the target architecture.
RUN set -eux; \
    if [ "$CLOUDFLARED_VERSION" = "latest" ]; then \
      url="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${TARGETARCH}"; \
    else \
      url="https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_VERSION}/cloudflared-linux-${TARGETARCH}"; \
    fi; \
    curl -fsSL "$url" -o /usr/local/bin/cloudflared; \
    chmod +x /usr/local/bin/cloudflared; \
    cloudflared --version

WORKDIR /app
ENV NODE_ENV=production \
    PORT=6374 \
    DATA_DIR=/data \
    DOCKER_SOCKET=/var/run/docker.sock \
    CLOUDFLARED_BIN=cloudflared

# Server bundle + production node_modules
COPY --from=server /srv/dist ./dist
COPY --from=server /srv/node_modules ./node_modules
COPY --from=server /srv/package.json ./package.json

# Built web UI (served by the server at /app/public)
COPY --from=web /web/dist ./public

# Entrypoint folds any mounted custom CA certs into the trust store on boot
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

VOLUME ["/data"]
EXPOSE 6374

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||6374)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# tini as PID 1 for correct signal handling + zombie reaping
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
