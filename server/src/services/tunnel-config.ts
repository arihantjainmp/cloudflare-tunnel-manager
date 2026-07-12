import fs from "node:fs";
import yaml from "js-yaml";
import { config } from "../config";
import { mappingsRepo, settingsRepo, MappingRow } from "../db";

interface IngressRule {
  hostname?: string;
  service: string;
  originRequest?: { noTLSVerify?: boolean };
}

interface TunnelConfigFile {
  tunnel: string;
  "credentials-file": string;
  ingress: IngressRule[];
}

export function credentialsFilePath(tunnelId: string): string {
  return `${config.dataDir}/${tunnelId}.json`;
}

function mappingToRule(m: MappingRow): IngressRule {
  const rule: IngressRule = {
    hostname: m.fqdn ?? undefined,
    service: `${m.scheme}://${m.target_host}:${m.target_port}`,
  };
  if (m.no_tls_verify) {
    rule.originRequest = { noTLSVerify: true };
  }
  return rule;
}

/**
 * Regenerate config.yml from the current set of mappings for the active tunnel.
 * Returns false if there is no tunnel configured yet.
 */
export function regenerateConfig(): boolean {
  const tunnelId = settingsRepo.get("tunnel_id");
  if (!tunnelId) return false;

  const ingress: IngressRule[] = mappingsRepo
    .all()
    .filter((m) => m.mode === "persistent" && m.fqdn)
    .map(mappingToRule);
  // cloudflared requires a catch-all rule at the end.
  ingress.push({ service: "http_status:404" });

  const cfg: TunnelConfigFile = {
    tunnel: tunnelId,
    "credentials-file": credentialsFilePath(tunnelId),
    ingress,
  };

  fs.writeFileSync(config.configPath, yaml.dump(cfg), { mode: 0o600 });
  return true;
}
