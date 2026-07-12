import { FastifyInstance } from "fastify";
import { requireAuth } from "../auth";
import { supervisor } from "../services/cloudflared";
import { cleanupPersistentTunnel } from "../services/cleanup";
import { settingsRepo } from "../db";

export async function tunnelRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/tunnel/status", { preHandler: requireAuth }, async () => {
    return {
      status: supervisor.getStatus(),
      tunnelId: settingsRepo.get("tunnel_id") || null,
      tunnelName: settingsRepo.get("tunnel_name") || null,
      zone: settingsRepo.get("zone") || null,
    };
  });

  app.post("/api/tunnel/restart", { preHandler: requireAuth }, async () => {
    supervisor.start();
    return { ok: true };
  });

  app.post("/api/tunnel/stop", { preHandler: requireAuth }, async () => {
    supervisor.stop();
    return { ok: true };
  });

  // Full teardown: delete DNS records + the tunnel on Cloudflare and clear
  // local mappings/config. Keeps cert.pem so the user stays logged in.
  app.post("/api/tunnel/delete", { preHandler: requireAuth }, async () => {
    const result = await cleanupPersistentTunnel();
    return { ok: true, ...result };
  });

  // Server-Sent Events stream of cloudflared logs + status changes.
  app.get(
    "/api/tunnel/logs",
    { preHandler: requireAuth },
    async (request, reply) => {
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      // Replay existing buffer first.
      for (const entry of supervisor.getLogs()) {
        reply.raw.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
      }
      reply.raw.write(
        `event: status\ndata: ${JSON.stringify({ status: supervisor.getStatus() })}\n\n`
      );

      const onLog = (entry: unknown) => {
        reply.raw.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
      };
      const onStatus = (status: string) => {
        reply.raw.write(
          `event: status\ndata: ${JSON.stringify({ status })}\n\n`
        );
      };

      supervisor.on("log", onLog);
      supervisor.on("status", onStatus);

      const keepAlive = setInterval(() => {
        reply.raw.write(`: ping\n\n`);
      }, 25_000);

      request.raw.on("close", () => {
        clearInterval(keepAlive);
        supervisor.off("log", onLog);
        supervisor.off("status", onStatus);
      });
    }
  );
}
