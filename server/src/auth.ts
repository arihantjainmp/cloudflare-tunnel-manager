import { FastifyReply, FastifyRequest } from "fastify";

export const AUTH_COOKIE = "cftm_session";

/**
 * preHandler guard. Rejects unauthenticated requests. The JWT is read from an
 * httpOnly cookie (configured in index.ts via @fastify/jwt cookie option).
 */
export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    reply.code(401).send({ error: "unauthorized" });
  }
}
