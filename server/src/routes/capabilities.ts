import { FastifyInstance } from "fastify";
import { probeDocker } from "../services/docker";
import { adminRepo, settingsRepo, TunnelMode } from "../db";
import { isLoggedIn } from "../services/cloudflared";

export async function capabilitiesRoutes(app: FastifyInstance): Promise<void> {
  // Public: the UI needs this before login to decide what to render.
  app.get("/api/capabilities", async () => {
    const dockerOk = await probeDocker();
    const hasAdmin = !!adminRepo.get();
    const loggedIntoCf = isLoggedIn();
    const tunnelId = settingsRepo.get("tunnel_id");
    const zone = settingsRepo.get("zone");
    const tunnelMode = (settingsRepo.get("tunnel_mode") as TunnelMode) || null;

    // Setup is complete when the mode is chosen, an admin exists, and (for
    // persistent mode) a tunnel has been created.
    const setupComplete =
      !!tunnelMode && hasAdmin && (tunnelMode === "quick" ? true : !!tunnelId);

    return {
      mode: dockerOk ? "discovery" : "manual",
      docker: dockerOk,
      tunnelMode,
      setupComplete,
      steps: {
        modeSelected: !!tunnelMode,
        cloudflareLogin: loggedIntoCf,
        tunnel: !!tunnelId,
        admin: hasAdmin,
      },
      zone: zone || null,
    };
  });
}
