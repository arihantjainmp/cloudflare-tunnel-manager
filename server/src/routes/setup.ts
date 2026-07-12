import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { adminRepo, settingsRepo } from "../db";
import {
  startLogin,
  getLoginSession,
  createTunnel,
  isLoggedIn,
  supervisor,
} from "../services/cloudflared";
import { regenerateConfig } from "../services/tunnel-config";
import { requireAuth } from "../auth";

/**
 * During first-run bootstrap (no admin yet) setup endpoints are open so the
 * wizard can run. Once an admin exists, they require authentication.
 */
async function setupGuard(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (!adminRepo.get()) return; // bootstrap phase
  await requireAuth(request, reply);
}

const modeSchema = z.object({
  mode: z.enum(["persistent", "quick"]),
});

const tunnelSchema = z.object({
  zone: z
    .string()
    .min(3)
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "must be a valid domain"),
  tunnelName: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/i, "letters, numbers and hyphens only"),
});

const adminSchema = z.object({
  username: z.string().min(3).max(64),
  password: z.string().min(8).max(200),
});

export async function setupRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/setup/mode",
    { preHandler: setupGuard },
    async (request, reply) => {
      const parsed = modeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_request" });
      }
      settingsRepo.set("tunnel_mode", parsed.data.mode);
      return { ok: true, mode: parsed.data.mode };
    }
  );

  app.post(
    "/api/setup/cf-login/start",
    { preHandler: setupGuard },
    async () => {
      const session = startLogin();
      return session;
    }
  );

  app.get(
    "/api/setup/cf-login/status",
    { preHandler: setupGuard },
    async () => {
      return getLoginSession();
    }
  );

  app.post(
    "/api/setup/tunnel",
    { preHandler: setupGuard },
    async (request, reply) => {
      if (!isLoggedIn()) {
        return reply.code(409).send({ error: "not_logged_in" });
      }
      const parsed = tunnelSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "invalid_request", details: parsed.error.issues });
      }
      const { zone, tunnelName } = parsed.data;

      // Reuse existing tunnel if already created.
      let tunnelId = settingsRepo.get("tunnel_id");
      if (!tunnelId) {
        try {
          tunnelId = await createTunnel(tunnelName);
        } catch (err) {
          return reply.code(500).send({
            error: "tunnel_create_failed",
            message: (err as Error).message,
          });
        }
        settingsRepo.set("tunnel_id", tunnelId);
        settingsRepo.set("tunnel_name", tunnelName);
      }
      settingsRepo.set("zone", zone.toLowerCase());
      regenerateConfig();
      supervisor.start();
      return { ok: true, tunnelId, zone: zone.toLowerCase() };
    }
  );

  app.post(
    "/api/setup/admin",
    { preHandler: setupGuard },
    async (request, reply) => {
      const parsed = adminSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "invalid_request", details: parsed.error.issues });
      }
      const { username, password } = parsed.data;
      const hash = bcrypt.hashSync(password, 10);
      adminRepo.upsert(username, hash);
      return { ok: true };
    }
  );
}
