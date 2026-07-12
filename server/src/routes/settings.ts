import { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth";
import { mappingsRepo, settingsRepo, TunnelMode } from "../db";
import { isLoggedIn } from "../services/cloudflared";
import { quickSupervisor } from "../services/quick-tunnel";
import { cleanupPersistentTunnel } from "../services/cleanup";

const modeSchema = z.object({ mode: z.enum(["persistent", "quick"]) });

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/settings", { preHandler: requireAuth }, async () => {
    const mode = (settingsRepo.get("tunnel_mode") as TunnelMode) || null;
    return {
      tunnelMode: mode,
      zone: settingsRepo.get("zone") || null,
      tunnelName: settingsRepo.get("tunnel_name") || null,
      cloudflareConnected: isLoggedIn(),
      quickRunning: quickSupervisor.runningCount(),
    };
  });

  // Switch tunnel mode. This stops all running tunnels and clears mappings,
  // because the two modes use incompatible URL models.
  app.post(
    "/api/settings/mode",
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = modeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_request" });
      }
      const newMode = parsed.data.mode;
      const currentMode =
        (settingsRepo.get("tunnel_mode") as TunnelMode) || null;

      if (currentMode === "persistent") {
        // Leaving persistent: fully tear down DNS + tunnel on Cloudflare.
        await cleanupPersistentTunnel();
      } else {
        // Leaving quick: just stop the child processes (Cloudflare auto-reclaims
        // ephemeral trycloudflare tunnels) and clear local mappings.
        quickSupervisor.stopAll();
        mappingsRepo.deleteAll();
      }

      settingsRepo.set("tunnel_mode", newMode);
      return { ok: true, mode: newMode };
    }
  );
}
