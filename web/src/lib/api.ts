export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown, message: string) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request<T>(
  method: string,
  url: string,
  body?: unknown
): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg =
      (data && (data.message || data.error)) ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, data, msg);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>("GET", url),
  post: <T>(url: string, body?: unknown) => request<T>("POST", url, body),
  del: <T>(url: string) => request<T>("DELETE", url),
};

/* ------------------------ typed domain models ------------------------ */

export type TunnelMode = "persistent" | "quick";

export interface Capabilities {
  mode: "discovery" | "manual";
  docker: boolean;
  tunnelMode: TunnelMode | null;
  setupComplete: boolean;
  steps: {
    modeSelected: boolean;
    cloudflareLogin: boolean;
    tunnel: boolean;
    admin: boolean;
  };
  zone: string | null;
}

export interface Mapping {
  id: number;
  mode: TunnelMode;
  subdomain: string | null;
  fqdn: string | null;
  public_url: string | null;
  target_host: string;
  target_port: number;
  scheme: "http" | "https";
  no_tls_verify: 0 | 1;
  status: string;
  created_at: string;
}

export interface Settings {
  tunnelMode: TunnelMode | null;
  zone: string | null;
  tunnelName: string | null;
  cloudflareConnected: boolean;
  quickRunning: number;
}

export interface QuickUpdate {
  id: number;
  status: "starting" | "running" | "errored";
  url: string | null;
}

export interface ContainerPort {
  privatePort: number;
  publicPort?: number;
  type: string;
}

export interface Container {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  networks: string[];
  ports: ContainerPort[];
}

export interface Reachability {
  known: boolean;
  reachable: boolean;
  targetNetworks: string[];
  selfNetworks: string[];
  sharedNetworks: string[];
  mode: "discovery" | "manual";
}

export interface TunnelStatus {
  status: "stopped" | "starting" | "running" | "reconnecting" | "errored";
  tunnelId: string | null;
  tunnelName: string | null;
  zone: string | null;
}

export interface LoginSession {
  url: string | null;
  done: boolean;
  error: string | null;
}
