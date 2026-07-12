import { FastifyInstance } from "fastify";
import { requireAuth } from "../auth";
import {
  listContainers,
  checkReachability,
  probeDocker,
  getSelfNetworks,
} from "../services/docker";

export async function containerRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/containers",
    { preHandler: requireAuth },
    async (_request, reply) => {
      const ok = await probeDocker();
      if (!ok) {
        return reply
          .code(409)
          .send({ error: "docker_unavailable", mode: "manual" });
      }
      const [containers, selfNetworks] = await Promise.all([
        listContainers(),
        getSelfNetworks(),
      ]);
      return { containers, selfNetworks };
    }
  );

  app.get<{ Querystring: { host?: string } }>(
    "/api/containers/reachability",
    { preHandler: requireAuth },
    async (request, reply) => {
      const host = request.query.host;
      if (!host) {
        return reply.code(400).send({ error: "missing_host" });
      }
      const ok = await probeDocker();
      if (!ok) {
        // In manual mode we cannot check; report unknown so UI doesn't block.
        return {
          known: false,
          reachable: false,
          targetNetworks: [],
          selfNetworks: [],
          sharedNetworks: [],
          mode: "manual",
        };
      }
      const result = await checkReachability(host);
      return { ...result, mode: "discovery" };
    }
  );
}
