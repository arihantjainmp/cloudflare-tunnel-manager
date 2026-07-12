import fs from "node:fs";
import { config } from "../config";
import { mappingsRepo, settingsRepo } from "../db";
import { supervisor, deleteTunnel } from "./cloudflared";
import { credentialsFilePath } from "./tunnel-config";
import { deleteDnsRecord } from "./cloudflare-api";

export interface CleanupResult {
  dnsDeleted: number;
  dnsFailed: number;
  tunnelDeleted: boolean;
}

/**
 * Full teardown of the persistent tunnel and its Cloudflare resources.
 * Used by the explicit "Delete tunnel" action and when switching away from
 * persistent mode. Best-effort: never throws. Keeps cert.pem so the user
 * remains logged in and can recreate a tunnel without re-authenticating.
 */
export async function cleanupPersistentTunnel(): Promise<CleanupResult> {
  const result: CleanupResult = {
    dnsDeleted: 0,
    dnsFailed: 0,
    tunnelDeleted: false,
  };

  // 1. Stop the tunnel process so the tunnel can be deleted.
  supervisor.stop();

  // 2. Delete DNS CNAME records for each persistent mapping.
  const persistentMappings = mappingsRepo
    .all()
    .filter((m) => m.mode === "persistent" && m.fqdn);
  for (const m of persistentMappings) {
    const ok = await deleteDnsRecord(m.fqdn as string);
    if (ok) result.dnsDeleted += 1;
    else result.dnsFailed += 1;
  }

  // 3. Clear local mappings.
  mappingsRepo.deleteAll();

  // 4. Delete the tunnel on Cloudflare (after a short drain delay).
  const tunnelId = settingsRepo.get("tunnel_id");
  if (tunnelId) {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      await deleteTunnel(tunnelId);
      result.tunnelDeleted = true;
    } catch {
      // Leave tunnelDeleted false; still clear local state below.
    }
    // Remove the credentials file.
    const credFile = credentialsFilePath(tunnelId);
    if (fs.existsSync(credFile)) {
      try {
        fs.rmSync(credFile);
      } catch {
        /* ignore */
      }
    }
  }

  // 5. Remove the ingress config and clear tunnel settings (keep cert.pem).
  if (fs.existsSync(config.configPath)) {
    try {
      fs.rmSync(config.configPath);
    } catch {
      /* ignore */
    }
  }
  settingsRepo.delete("tunnel_id");
  settingsRepo.delete("tunnel_name");
  settingsRepo.delete("zone");

  return result;
}
