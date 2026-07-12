import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  dockerSocket: string;
  cloudflaredBin: string;
  sessionSecret: string;
  dbPath: string;
  certPath: string;
  configPath: string;
  webRoot: string;
  isProduction: boolean;
  cookieSecure: boolean;
  trustProxy: boolean;
  logLevel: string;
}

function envBool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Resolve or generate a stable session secret. If SESSION_SECRET is not
 * provided we persist a generated one inside DATA_DIR so sessions survive
 * restarts without requiring the user to manage a secret.
 */
function resolveSessionSecret(dataDir: string): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const secretFile = path.join(dataDir, ".session-secret");
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, "utf8").trim();
  }
  const secret = crypto.randomBytes(48).toString("hex");
  fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  return secret;
}

export function loadConfig(): AppConfig {
  const dataDir = process.env.DATA_DIR || "/data";
  ensureDir(dataDir);

  const isProduction = process.env.NODE_ENV !== "development";
  // In production the built web assets are copied next to the server bundle.
  const webRoot =
    process.env.WEB_ROOT || path.resolve(__dirname, "..", "public");

  return {
    port: Number(process.env.PORT || 6374),
    host: process.env.HOST || "0.0.0.0",
    dataDir,
    dockerSocket: process.env.DOCKER_SOCKET || "/var/run/docker.sock",
    cloudflaredBin: process.env.CLOUDFLARED_BIN || "cloudflared",
    sessionSecret: resolveSessionSecret(dataDir),
    dbPath: path.join(dataDir, "manager.db"),
    certPath: path.join(dataDir, "cert.pem"),
    configPath: path.join(dataDir, "config.yml"),
    webRoot,
    isProduction,
    // Set COOKIE_SECURE=true when serving over HTTPS (recommended in prod).
    cookieSecure: envBool("COOKIE_SECURE", false),
    // The manager typically runs behind a reverse proxy / Cloudflare tunnel.
    trustProxy: envBool("TRUST_PROXY", true),
    logLevel: process.env.LOG_LEVEL || (isProduction ? "info" : "debug"),
  };
}

export const config = loadConfig();
