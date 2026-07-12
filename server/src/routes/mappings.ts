import { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth";
import { mappingsRepo, settingsRepo, TunnelMode } from "../db";
import { routeDns, supervisor } from "../services/cloudflared";
import { quickSupervisor } from "../services/quick-tunnel";
import { regenerateConfig } from "../services/tunnel-config";
import { deleteDnsRecord } from "../services/cloudflare-api";

const persistentSchema = z.object({
  subdomain: z
    .string()
    .min(1)
    .regex(
      /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i,
      "invalid subdomain"
    ),
  targetHost: z.string().min(1),
  targetPort: z.number().int().min(1).max(65535),
  scheme: z.enum(["http", "https"]).default("http"),
  noTlsVerify: z.boolean().default(false),
});

const quickSchema = z.object({
  targetHost: z.string().min(1),
  targetPort: z.number().int().min(1).max(65535),
  scheme: z.enum(["http", "https"]).default("http"),
});

export async function mappingRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/mappings", { preHandler: requireAuth }, async () => {
    return { mappings: mappingsRepo.all() };
  });

  app.post(
    "/api/mappings",
    { preHandler: requireAuth },
    async (request, reply) => {
      const mode = (settingsRepo.get("tunnel_mode") as TunnelMode) || null;
      if (!mode) {
        return reply.code(409).send({ error: "setup_incomplete" });
      }

      /* ------------------------------ QUICK ------------------------------ */
      if (mode === "quick") {
        const parsed = quickSchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send({ error: "invalid_request", details: parsed.error.issues });
        }
        const { targetHost, targetPort, scheme } = parsed.data;
        const row = mappingsRepo.create({
          mode: "quick",
          subdomain: null,
          fqdn: null,
          public_url: null,
          target_host: targetHost,
          target_port: targetPort,
          scheme,
          no_tls_verify: 0,
          status: "pending",
        });
        quickSupervisor.start(row);
        return { ok: true, mapping: mappingsRepo.get(row.id) };
      }

      /* --------------------------- PERSISTENT ---------------------------- */
      const tunnelId = settingsRepo.get("tunnel_id");
      const zone = settingsRepo.get("zone");
      if (!tunnelId || !zone) {
        return reply.code(409).send({ error: "setup_incomplete" });
      }
      const parsed = persistentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "invalid_request", details: parsed.error.issues });
      }
      const { subdomain, targetHost, targetPort, scheme, noTlsVerify } =
        parsed.data;
      const sub = subdomain.toLowerCase();
      const fqdn = sub === zone ? zone : `${sub}.${zone}`;

      if (mappingsRepo.getByFqdn(fqdn)) {
        return reply.code(409).send({ error: "duplicate", fqdn });
      }

      const row = mappingsRepo.create({
        mode: "persistent",
        subdomain: sub,
        fqdn,
        public_url: null,
        target_host: targetHost,
        target_port: targetPort,
        scheme,
        no_tls_verify: noTlsVerify ? 1 : 0,
        status: "pending",
      });

      try {
        await routeDns(tunnelId, fqdn);
      } catch (err) {
        mappingsRepo.updateStatus(row.id, "dns_error");
        return reply.code(500).send({
          error: "dns_failed",
          message: (err as Error).message,
          mapping: mappingsRepo.get(row.id),
        });
      }
      regenerateConfig();
      supervisor.reload();
      mappingsRepo.updateStatus(row.id, "active");
      return { ok: true, mapping: mappingsRepo.get(row.id) };
    }
  );

  app.delete<{ Params: { id: string } }>(
    "/api/mappings/:id",
    { preHandler: requireAuth },
    async (request, reply) => {
      const id = Number(request.params.id);
      const existing = mappingsRepo.get(id);
      if (!existing) {
        return reply.code(404).send({ error: "not_found" });
      }
      if (existing.mode === "quick") {
        quickSupervisor.stop(id);
        mappingsRepo.delete(id);
        return { ok: true };
      }
      mappingsRepo.delete(id);
      regenerateConfig();
      supervisor.reload();
      // Best-effort: delete the DNS CNAME so nothing dangles in Cloudflare.
      let dnsDeleted = false;
      if (existing.fqdn) {
        dnsDeleted = await deleteDnsRecord(existing.fqdn);
      }
      return { ok: true, dnsDeleted };
    }
  );

  // SSE stream: live quick-tunnel URL/status updates for auto-refresh.
  app.get(
    "/api/mappings/stream",
    { preHandler: requireAuth },
    async (request, reply) => {
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      // Send current states + buffered logs first.
      for (const state of quickSupervisor.getStates()) {
        reply.raw.write(`event: update\ndata: ${JSON.stringify(state)}\n\n`);
      }
      for (const entry of quickSupervisor.getLogs()) {
        reply.raw.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
      }

      const onUpdate = (state: unknown) => {
        reply.raw.write(`event: update\ndata: ${JSON.stringify(state)}\n\n`);
      };
      const onLog = (entry: unknown) => {
        reply.raw.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
      };
      quickSupervisor.on("update", onUpdate);
      quickSupervisor.on("log", onLog);

      const keepAlive = setInterval(
        () => reply.raw.write(`: ping\n\n`),
        25_000
      );

      request.raw.on("close", () => {
        clearInterval(keepAlive);
        quickSupervisor.off("update", onUpdate);
        quickSupervisor.off("log", onLog);
      });
    }
  );
}
