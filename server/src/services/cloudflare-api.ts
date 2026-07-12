import fs from "node:fs";
import { config } from "../config";

interface CfCredentials {
  zoneID: string;
  accountID?: string;
  apiToken?: string;
  serviceKey?: string;
}

const API_BASE = "https://api.cloudflare.com/client/v4";

let cached: CfCredentials | null = null;

/**
 * Extract the credentials cloudflared stores in cert.pem. The file contains a
 * base64-encoded JSON blob in an "ARGO TUNNEL TOKEN" PEM block that includes
 * the zone id and a zone-scoped API token which cloudflared uses for DNS
 * routing. We reuse it to delete DNS records (no extra setup needed).
 */
export function parseCredentials(): CfCredentials | null {
  if (cached) return cached;
  if (!fs.existsSync(config.certPath)) return null;
  try {
    const pem = fs.readFileSync(config.certPath, "utf8");
    const match = pem.match(
      /-----BEGIN ARGO TUNNEL TOKEN-----([\s\S]*?)-----END ARGO TUNNEL TOKEN-----/
    );
    if (!match) return null;
    const b64 = match[1].replace(/\s+/g, "");
    const json = Buffer.from(b64, "base64").toString("utf8");
    const parsed = JSON.parse(json) as CfCredentials;
    if (!parsed.zoneID) return null;
    cached = parsed;
    return cached;
  } catch {
    return null;
  }
}

/** Reset the cached credentials (e.g. after logout / cert removal). */
export function resetCredentials(): void {
  cached = null;
}

function authHeaders(creds: CfCredentials): Record<string, string> {
  if (creds.apiToken) {
    return { Authorization: `Bearer ${creds.apiToken}` };
  }
  if (creds.serviceKey) {
    return { "X-Auth-User-Service-Key": creds.serviceKey };
  }
  return {};
}

/**
 * Delete the CNAME DNS record for the given hostname. Best-effort: returns true
 * if a record was deleted, false otherwise (including "not found" / no creds).
 */
export async function deleteDnsRecord(fqdn: string): Promise<boolean> {
  const creds = parseCredentials();
  if (!creds) return false;
  const headers = {
    ...authHeaders(creds),
    "Content-Type": "application/json",
  };
  try {
    const listUrl = `${API_BASE}/zones/${creds.zoneID}/dns_records?type=CNAME&name=${encodeURIComponent(
      fqdn
    )}`;
    const listRes = await fetch(listUrl, { headers });
    if (!listRes.ok) return false;
    const listBody = (await listRes.json()) as {
      result?: Array<{ id: string }>;
    };
    const records = listBody.result || [];
    if (records.length === 0) return false;

    let deletedAny = false;
    for (const rec of records) {
      const delRes = await fetch(
        `${API_BASE}/zones/${creds.zoneID}/dns_records/${rec.id}`,
        { method: "DELETE", headers }
      );
      if (delRes.ok) deletedAny = true;
    }
    return deletedAny;
  } catch {
    return false;
  }
}
