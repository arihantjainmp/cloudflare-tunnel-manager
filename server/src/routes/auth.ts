import { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { adminRepo } from "../db";
import { config } from "../config";
import { AUTH_COOKIE, requireAuth } from "../auth";

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/auth/login",
    {
      config: {
        rateLimit: { max: 10, timeWindow: "1 minute" },
      },
    },
    async (request, reply) => {
      const parsed = loginSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_request" });
      }
      const admin = adminRepo.get();
      if (!admin) {
        return reply.code(409).send({ error: "not_configured" });
      }
      const { username, password } = parsed.data;
      const ok =
        username === admin.username &&
        bcrypt.compareSync(password, admin.password_hash);
      if (!ok) {
        return reply.code(401).send({ error: "invalid_credentials" });
      }
      const token = await reply.jwtSign(
        { sub: admin.username },
        { expiresIn: "7d" }
      );
      reply.setCookie(AUTH_COOKIE, token, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: config.cookieSecure,
        maxAge: 60 * 60 * 24 * 7,
      });
      return { ok: true, username: admin.username };
    }
  );

  app.post("/api/auth/logout", async (_request, reply) => {
    reply.clearCookie(AUTH_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/api/auth/me", { preHandler: requireAuth }, async (request) => {
    return { username: (request.user as { sub: string }).sub };
  });
}
