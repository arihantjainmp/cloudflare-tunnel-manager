import fs from "node:fs";
import Docker from "dockerode";
import { config } from "../config";

export interface DiscoveredPort {
  privatePort: number;
  publicPort?: number;
  type: string;
}

export interface DiscoveredContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  networks: string[];
  ports: DiscoveredPort[];
}

let docker: Docker | null = null;
let lastProbeOk = false;

/**
 * Return a Docker client if the socket exists, otherwise null. We re-check the
 * socket each time so discovery can appear/disappear at runtime.
 */
function getClient(): Docker | null {
  try {
    if (!fs.existsSync(config.dockerSocket)) {
      docker = null;
      return null;
    }
    if (!docker) {
      docker = new Docker({ socketPath: config.dockerSocket });
    }
    return docker;
  } catch {
    docker = null;
    return null;
  }
}

/**
 * Probe the Docker API. Determines whether the app runs in "discovery" or
 * "manual" mode. Never throws.
 */
export async function probeDocker(): Promise<boolean> {
  const client = getClient();
  if (!client) {
    lastProbeOk = false;
    return false;
  }
  try {
    await client.version();
    lastProbeOk = true;
    return true;
  } catch {
    lastProbeOk = false;
    return false;
  }
}

export function lastKnownDockerState(): boolean {
  return lastProbeOk;
}

function normalizeName(names: string[] | undefined): string {
  const raw = names?.[0] || "";
  return raw.replace(/^\//, "");
}

/**
 * The self container may be attached to several networks. We expose them so
 * the reachability preflight can compare against target containers.
 */
export async function getSelfNetworks(): Promise<string[]> {
  const client = getClient();
  if (!client) return [];
  try {
    // Docker exposes the container id via the cgroup / hostname. hostname is
    // the short container id by default.
    const hostname = fs.existsSync("/etc/hostname")
      ? fs.readFileSync("/etc/hostname", "utf8").trim()
      : "";
    if (!hostname) return [];
    const self = client.getContainer(hostname);
    const info = await self.inspect();
    return Object.keys(info.NetworkSettings?.Networks || {});
  } catch {
    return [];
  }
}

export async function listContainers(): Promise<DiscoveredContainer[]> {
  const client = getClient();
  if (!client) return [];
  try {
    const containers = await client.listContainers({ all: true });
    return containers.map((c) => {
      const networks = Object.keys(c.NetworkSettings?.Networks || {});
      const ports: DiscoveredPort[] = (c.Ports || [])
        .filter((p) => p.PrivatePort)
        .map((p) => ({
          privatePort: p.PrivatePort,
          publicPort: p.PublicPort,
          type: p.Type || "tcp",
        }));
      // De-duplicate ports by privatePort
      const seen = new Set<number>();
      const uniquePorts = ports.filter((p) => {
        if (seen.has(p.privatePort)) return false;
        seen.add(p.privatePort);
        return true;
      });
      return {
        id: c.Id.slice(0, 12),
        name: normalizeName(c.Names),
        image: c.Image,
        state: c.State,
        status: c.Status,
        networks,
        ports: uniquePorts,
      };
    });
  } catch {
    return [];
  }
}

/**
 * Given a target host (container name), check whether it shares a network with
 * the manager container. Returns a hint object used by the UI preflight.
 */
export async function checkReachability(targetHost: string): Promise<{
  known: boolean;
  reachable: boolean;
  targetNetworks: string[];
  selfNetworks: string[];
  sharedNetworks: string[];
}> {
  const containers = await listContainers();
  const selfNetworks = await getSelfNetworks();
  const target = containers.find((c) => c.name === targetHost);
  if (!target) {
    return {
      known: false,
      reachable: false,
      targetNetworks: [],
      selfNetworks,
      sharedNetworks: [],
    };
  }
  const shared = target.networks.filter((n) => selfNetworks.includes(n));
  return {
    known: true,
    reachable: shared.length > 0,
    targetNetworks: target.networks,
    selfNetworks,
    sharedNetworks: shared,
  };
}
