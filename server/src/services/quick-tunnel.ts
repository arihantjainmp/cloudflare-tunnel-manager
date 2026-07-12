import { spawn, ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { config } from "../config";
import { mappingsRepo, MappingRow } from "../db";

const CF_ENV = { ...process.env, HOME: config.dataDir };

const TRYCLOUDFLARE_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

export interface QuickTunnelState {
  id: number;
  status: "starting" | "running" | "errored";
  url: string | null;
}

interface ManagedProc {
  proc: ChildProcess;
  state: QuickTunnelState;
  restartAttempts: number;
  restartTimer: NodeJS.Timeout | null;
  stopping: boolean;
}

interface LogLine {
  ts: string;
  mappingId: number;
  line: string;
}

/**
 * Manages one `cloudflared tunnel --url ...` process per quick-mode mapping.
 * Each process is assigned an ephemeral *.trycloudflare.com URL which we parse
 * from its output and persist. On (re)start a fresh URL is captured and the UI
 * is notified via the "update" event.
 */
class QuickTunnelSupervisor extends EventEmitter {
  private procs = new Map<number, ManagedProc>();
  private logs: LogLine[] = [];
  private readonly maxLogs = 500;

  getLogs(): LogLine[] {
    return [...this.logs];
  }

  getStates(): QuickTunnelState[] {
    return [...this.procs.values()].map((m) => m.state);
  }

  getState(id: number): QuickTunnelState | undefined {
    return this.procs.get(id)?.state;
  }

  runningCount(): number {
    return [...this.procs.values()].filter((m) => m.state.status === "running")
      .length;
  }

  private pushLog(mappingId: number, line: string): void {
    const entry = {
      ts: new Date().toISOString(),
      mappingId,
      line: line.trimEnd(),
    };
    this.logs.push(entry);
    if (this.logs.length > this.maxLogs) this.logs.shift();
    this.emit("log", entry);
  }

  private emitUpdate(state: QuickTunnelState): void {
    this.emit("update", { ...state });
  }

  /** Start (or restart) a quick tunnel for a mapping. */
  start(mapping: MappingRow): void {
    this.stop(mapping.id, /* keepRow */ true);

    const target = `${mapping.scheme}://${mapping.target_host}:${mapping.target_port}`;
    const state: QuickTunnelState = {
      id: mapping.id,
      status: "starting",
      url: null,
    };

    const proc = spawn(
      config.cloudflaredBin,
      ["tunnel", "--no-autoupdate", "--url", target],
      { env: CF_ENV }
    );

    const managed: ManagedProc = {
      proc,
      state,
      restartAttempts: 0,
      restartTimer: null,
      stopping: false,
    };
    this.procs.set(mapping.id, managed);
    mappingsRepo.updateQuick(mapping.id, null, "starting");
    this.emitUpdate(state);
    this.pushLog(mapping.id, `Starting quick tunnel -> ${target}`);

    const handle = (buf: Buffer) => {
      const text = buf.toString();
      this.pushLog(mapping.id, text);
      const match = text.match(TRYCLOUDFLARE_RE);
      if (match && state.url !== match[0]) {
        state.url = match[0];
        state.status = "running";
        mappingsRepo.updateQuick(mapping.id, state.url, "active");
        this.emitUpdate(state);
      }
    };
    proc.stdout?.on("data", handle);
    proc.stderr?.on("data", handle);

    proc.on("exit", (code, signal) => {
      this.pushLog(
        mapping.id,
        `quick tunnel exited (code=${code}, signal=${signal})`
      );
      if (managed.stopping) return;
      state.status = "errored";
      state.url = null;
      mappingsRepo.updateQuick(mapping.id, null, "errored");
      this.emitUpdate(state);
      this.scheduleRestart(mapping);
    });

    proc.on("error", (err) => {
      this.pushLog(mapping.id, `Failed to spawn cloudflared: ${err.message}`);
      state.status = "errored";
      this.emitUpdate(state);
    });
  }

  private scheduleRestart(mapping: MappingRow): void {
    const managed = this.procs.get(mapping.id);
    if (!managed || managed.restartTimer) return;
    managed.restartAttempts += 1;
    const delay = Math.min(
      30_000,
      1000 * 2 ** Math.min(managed.restartAttempts, 5)
    );
    this.pushLog(
      mapping.id,
      `Restarting quick tunnel in ${Math.round(delay / 1000)}s...`
    );
    managed.restartTimer = setTimeout(() => {
      managed.restartTimer = null;
      if (!managed.stopping) {
        // Re-read the mapping in case it changed/was deleted.
        const fresh = mappingsRepo.get(mapping.id);
        if (fresh) this.start(fresh);
      }
    }, delay);
  }

  /** Stop a single quick tunnel. */
  stop(id: number, keepRow = false): void {
    const managed = this.procs.get(id);
    if (!managed) return;
    managed.stopping = true;
    if (managed.restartTimer) {
      clearTimeout(managed.restartTimer);
      managed.restartTimer = null;
    }
    managed.proc.removeAllListeners("exit");
    managed.proc.kill("SIGTERM");
    this.procs.delete(id);
    if (!keepRow) {
      this.pushLog(id, "quick tunnel stopped.");
    }
  }

  /** Start quick tunnels for all quick-mode mappings (used on boot). */
  startAll(): void {
    for (const m of mappingsRepo.all()) {
      if (m.mode === "quick") this.start(m);
    }
  }

  /** Stop every quick tunnel. */
  stopAll(): void {
    for (const id of [...this.procs.keys()]) {
      this.stop(id);
    }
  }
}

export const quickSupervisor = new QuickTunnelSupervisor();
