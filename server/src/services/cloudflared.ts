import { spawn, ChildProcess, execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { promisify } from "node:util";
import { config } from "../config";
import { settingsRepo } from "../db";
import { credentialsFilePath, regenerateConfig } from "./tunnel-config";

const execFileAsync = promisify(execFile);

const CF_ENV = {
  ...process.env,
  HOME: config.dataDir,
  TUNNEL_ORIGIN_CERT: config.certPath,
};

export type TunnelStatus =
  "stopped" | "starting" | "running" | "reconnecting" | "errored";

interface LogLine {
  ts: string;
  line: string;
}

class CloudflaredSupervisor extends EventEmitter {
  private proc: ChildProcess | null = null;
  private status: TunnelStatus = "stopped";
  private logs: LogLine[] = [];
  private readonly maxLogs = 500;
  private restartAttempts = 0;
  private stopping = false;
  private restartTimer: NodeJS.Timeout | null = null;

  getStatus(): TunnelStatus {
    return this.status;
  }

  getLogs(): LogLine[] {
    return [...this.logs];
  }

  private setStatus(status: TunnelStatus): void {
    if (this.status !== status) {
      this.status = status;
      this.emit("status", status);
    }
  }

  private pushLog(line: string): void {
    const entry = { ts: new Date().toISOString(), line: line.trimEnd() };
    this.logs.push(entry);
    if (this.logs.length > this.maxLogs) this.logs.shift();
    this.emit("log", entry);
    // Infer connection health from cloudflared output.
    if (/Registered tunnel connection|Connection .* registered/i.test(line)) {
      this.setStatus("running");
      this.restartAttempts = 0;
    } else if (
      /Retrying connection|connection terminated|Unable to reach/i.test(line)
    ) {
      if (this.status === "running") this.setStatus("reconnecting");
    }
  }

  /** Start (or restart) the tunnel process for the configured tunnel. */
  start(): void {
    const tunnelId = settingsRepo.get("tunnel_id");
    if (!tunnelId) {
      this.pushLog("No tunnel configured yet; not starting cloudflared.");
      return;
    }
    if (!fs.existsSync(config.configPath)) {
      regenerateConfig();
    }
    this.stopInternal();
    this.stopping = false;
    this.setStatus("starting");
    this.pushLog(`Starting cloudflared for tunnel ${tunnelId}`);

    const proc = spawn(
      config.cloudflaredBin,
      ["tunnel", "--config", config.configPath, "--no-autoupdate", "run"],
      { env: CF_ENV }
    );
    this.proc = proc;

    proc.stdout?.on("data", (d) => this.pushLog(d.toString()));
    proc.stderr?.on("data", (d) => this.pushLog(d.toString()));

    proc.on("exit", (code, signal) => {
      this.pushLog(`cloudflared exited (code=${code}, signal=${signal})`);
      this.proc = null;
      if (this.stopping) {
        this.setStatus("stopped");
        return;
      }
      // Unexpected exit -> supervised restart with backoff.
      this.setStatus("errored");
      this.scheduleRestart();
    });

    proc.on("error", (err) => {
      this.pushLog(`Failed to spawn cloudflared: ${err.message}`);
      this.setStatus("errored");
    });
  }

  private scheduleRestart(): void {
    if (this.restartTimer) return;
    this.restartAttempts += 1;
    const delay = Math.min(
      30_000,
      1000 * 2 ** Math.min(this.restartAttempts, 5)
    );
    this.pushLog(`Restarting cloudflared in ${Math.round(delay / 1000)}s...`);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopping) this.start();
    }, delay);
  }

  private stopInternal(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc) {
      this.proc.removeAllListeners("exit");
      this.proc.kill("SIGTERM");
      this.proc = null;
    }
  }

  /** Fully stop the tunnel (no restart). */
  stop(): void {
    this.stopping = true;
    this.stopInternal();
    this.setStatus("stopped");
    this.pushLog("cloudflared stopped by request.");
  }

  /** Apply config changes by regenerating config.yml and restarting. */
  reload(): void {
    this.pushLog("Applying configuration change (reload)...");
    regenerateConfig();
    if (settingsRepo.get("tunnel_id")) {
      this.start();
    }
  }
}

export const supervisor = new CloudflaredSupervisor();

/* ------------------------------------------------------------------ */
/* One-shot cloudflared commands (login, create, route dns, delete)    */
/* ------------------------------------------------------------------ */

export interface LoginSession {
  url: string | null;
  done: boolean;
  error: string | null;
}

let loginProc: ChildProcess | null = null;
let loginSession: LoginSession = { url: null, done: false, error: null };

const URL_RE = /https:\/\/[^\s]*cloudflare[^\s]*/i;

/** Start the interactive `cloudflared tunnel login` flow. */
export function startLogin(): LoginSession {
  // If a cert already exists we're effectively logged in.
  if (fs.existsSync(config.certPath)) {
    loginSession = { url: null, done: true, error: null };
    return loginSession;
  }
  if (loginProc) {
    return loginSession;
  }
  loginSession = { url: null, done: false, error: null };

  const proc = spawn(config.cloudflaredBin, ["tunnel", "login"], {
    env: CF_ENV,
  });
  loginProc = proc;

  const handle = (buf: Buffer) => {
    const text = buf.toString();
    const match = text.match(URL_RE);
    if (match && !loginSession.url) {
      loginSession.url = match[0];
    }
  };
  proc.stdout?.on("data", handle);
  proc.stderr?.on("data", handle);

  proc.on("exit", () => {
    loginProc = null;
    if (fs.existsSync(config.certPath)) {
      loginSession.done = true;
    } else if (!loginSession.error) {
      loginSession.error = "Login did not complete (no certificate written).";
    }
  });

  // Poll for the cert file appearing (login process writes it then exits).
  const poll = setInterval(() => {
    if (fs.existsSync(config.certPath)) {
      loginSession.done = true;
      clearInterval(poll);
      if (loginProc) {
        loginProc.kill("SIGTERM");
        loginProc = null;
      }
    }
  }, 1500);

  return loginSession;
}

export function getLoginSession(): LoginSession {
  if (fs.existsSync(config.certPath)) {
    loginSession.done = true;
  }
  return loginSession;
}

export function isLoggedIn(): boolean {
  return fs.existsSync(config.certPath);
}

/** Create a new named tunnel. Returns the tunnel UUID. */
export async function createTunnel(name: string): Promise<string> {
  const credFile = `${config.dataDir}/__pending_cred.json`;
  await execFileAsync(
    config.cloudflaredBin,
    ["tunnel", "create", "--credentials-file", credFile, name],
    { env: CF_ENV }
  );
  // Discover the tunnel id by listing tunnels and matching the name.
  const { stdout } = await execFileAsync(
    config.cloudflaredBin,
    ["tunnel", "list", "--output", "json"],
    { env: CF_ENV }
  );
  const tunnels = JSON.parse(stdout) as Array<{ id: string; name: string }>;
  const created = tunnels.find((t) => t.name === name);
  if (!created) throw new Error("Tunnel created but could not be located.");
  // Move credentials to the canonical <id>.json path.
  const target = credentialsFilePath(created.id);
  if (fs.existsSync(credFile) && credFile !== target) {
    fs.renameSync(credFile, target);
  }
  return created.id;
}

/** Create the DNS route (CNAME) for a hostname on the given tunnel. */
export async function routeDns(
  tunnelId: string,
  hostname: string
): Promise<void> {
  await execFileAsync(
    config.cloudflaredBin,
    ["tunnel", "route", "dns", "--overwrite-dns", tunnelId, hostname],
    { env: CF_ENV }
  );
}

/** Delete a tunnel (used for teardown/reset). */
export async function deleteTunnel(tunnelId: string): Promise<void> {
  await execFileAsync(
    config.cloudflaredBin,
    ["tunnel", "delete", "-f", tunnelId],
    { env: CF_ENV }
  );
}
