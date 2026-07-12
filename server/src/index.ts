import fs from "node:fs";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { config } from "./config";
import { AUTH_COOKIE } from "./auth";
import { authRoutes } from "./routes/auth";
import { capabilitiesRoutes } from "./routes/capabilities";
import { setupRoutes } from "./routes/setup";
import { containerRoutes } from "./routes/containers";
import { mappingRoutes } from "./routes/mappings";
import { tunnelRoutes } from "./routes/tunnel";
import { settingsRoutes } from "./routes/settings";
import { settingsRepo, TunnelMode } from "./db";
import { supervisor } from "./services/cloudflared";
import { quickSupervisor } from "./services/quick-tunnel";
import { regenerateConfig } from "./services/tunnel-config";

async function main(): Promise<void> {
  const app = Fastify({
    trustProxy: config.trustProxy,
    bodyLimit: 1_048_576, // 1 MiB
    logger: {
      level: config.logLevel,
      transport: config.isProduction ? undefined : { target: "pino-pretty" },
    },
  });

  // Security headers. CSP is disabled by default because it can break the SPA;
  // add one at your reverse proxy if you need it.
  await app.register(helmet, { contentSecurityPolicy: false });

  // Global rate limit (login has a stricter per-route limit).
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    allowList: () => false,
  });

  await app.register(cookie);
  await app.register(jwt, {
    secret: config.sessionSecret,
    cookie: { cookieName: AUTH_COOKIE, signed: false },
  });

  // Liveness/readiness probe (unauthenticated, not rate-limited hard).
  app.get("/api/health", async () => ({ status: "ok" }));

  // API routes
  await app.register(authRoutes);
  await app.register(capabilitiesRoutes);
  await app.register(setupRoutes);
  await app.register(containerRoutes);
  await app.register(mappingRoutes);
  await app.register(tunnelRoutes);
  await app.register(settingsRoutes);

  // Serve the built React UI (production) with SPA fallback.
  if (fs.existsSync(config.webRoot)) {
    await app.register(fastifyStatic, {
      root: config.webRoot,
      wildcard: false,
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url && request.raw.url.startsWith("/api")) {
        return reply.code(404).send({ error: "not_found" });
      }
      return reply.sendFile("index.html");
    });
  } else {
    app.log.warn(
      `Web root not found at ${config.webRoot}; UI will not be served.`
    );
  }

  // Resume the configured tunnel mode on boot.
  const bootMode = (settingsRepo.get("tunnel_mode") as TunnelMode) || null;
  if (bootMode === "quick") {
    quickSupervisor.startAll();
  } else if (settingsRepo.get("tunnel_id")) {
    regenerateConfig();
    supervisor.start();
  }

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}, shutting down...`);
    // Non-destructive by design: we only stop processes here. Persistent
    // tunnels + DNS are preserved across restarts and are only torn down via
    // explicit actions (mapping delete, "Delete tunnel", or mode switch).
    // Quick tunnels are ephemeral and auto-reclaimed by Cloudflare when their
    // connections drop.
    supervisor.stop();
    quickSupervisor.stopAll();
    await app.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`Cloudflare Tunnel Manager listening on :${config.port}`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("Fatal startup error:", err);
  process.exit(1);
});
