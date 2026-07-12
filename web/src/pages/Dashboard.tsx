import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { RotateCw, Square, Activity, Globe, Server, Zap } from "lucide-react";
import { api, Settings, TunnelMode, TunnelStatus } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface LogEntry {
  ts: string;
  line: string;
  mappingId?: number;
}

const STATUS_VARIANT: Record<
  TunnelStatus["status"],
  "success" | "warning" | "destructive" | "secondary"
> = {
  running: "success",
  starting: "warning",
  reconnecting: "warning",
  errored: "destructive",
  stopped: "secondary",
};

export function Dashboard({ tunnelMode }: { tunnelMode: TunnelMode | null }) {
  return tunnelMode === "quick" ? <QuickDashboard /> : <PersistentDashboard />;
}

function LogBox({ logs }: { logs: LogEntry[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [logs]);
  return (
    <div
      ref={ref}
      className="mono h-80 overflow-auto rounded-md border bg-black/40 p-3 text-xs leading-relaxed"
    >
      {logs.length === 0 ? (
        <div className="text-muted-foreground">Waiting for logs...</div>
      ) : (
        logs.map((l, i) => (
          <div key={i} className="whitespace-pre-wrap break-all">
            <span className="text-muted-foreground">
              {new Date(l.ts).toLocaleTimeString()}{" "}
              {l.mappingId != null ? `[#${l.mappingId}] ` : ""}
            </span>
            {l.line}
          </div>
        ))
      )}
    </div>
  );
}

function PersistentDashboard() {
  const [info, setInfo] = useState<TunnelStatus | null>(null);
  const [status, setStatus] = useState<TunnelStatus["status"]>("stopped");
  const [logs, setLogs] = useState<LogEntry[]>([]);

  async function loadStatus() {
    const s = await api.get<TunnelStatus>("/api/tunnel/status");
    setInfo(s);
    setStatus(s.status);
  }

  useEffect(() => {
    loadStatus();
    const es = new EventSource("/api/tunnel/logs", { withCredentials: true });
    es.addEventListener("log", (e) => {
      const entry = JSON.parse((e as MessageEvent).data) as LogEntry;
      setLogs((prev) => [...prev.slice(-499), entry]);
    });
    es.addEventListener("status", (e) => {
      const { status } = JSON.parse((e as MessageEvent).data) as {
        status: TunnelStatus["status"];
      };
      setStatus(status);
    });
    return () => es.close();
  }, []);

  async function restart() {
    await api.post("/api/tunnel/restart");
    toast.success("Tunnel restarting");
  }
  async function stop() {
    await api.post("/api/tunnel/stop");
    toast.message("Tunnel stopped");
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Live status of your Cloudflare tunnel.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={restart}>
            <RotateCw className="h-4 w-4" /> Restart
          </Button>
          <Button variant="outline" size="sm" onClick={stop}>
            <Square className="h-4 w-4" /> Stop
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={Activity} label="Status">
          <Badge variant={STATUS_VARIANT[status]} className="text-sm">
            {status}
          </Badge>
        </StatCard>
        <StatCard icon={Globe} label="Zone">
          <span className="mono text-sm">{info?.zone || "-"}</span>
        </StatCard>
        <StatCard icon={Server} label="Tunnel">
          <span className="truncate text-sm">{info?.tunnelName || "-"}</span>
        </StatCard>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">cloudflared logs</CardTitle>
        </CardHeader>
        <CardContent>
          <LogBox logs={logs} />
        </CardContent>
      </Card>
    </div>
  );
}

function QuickDashboard() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [total, setTotal] = useState(0);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  async function loadStats() {
    const [s, m] = await Promise.all([
      api.get<Settings>("/api/settings"),
      api.get<{ mappings: unknown[] }>("/api/mappings"),
    ]);
    setSettings(s);
    setTotal(m.mappings.length);
  }

  useEffect(() => {
    loadStats();
    const es = new EventSource("/api/mappings/stream", {
      withCredentials: true,
    });
    es.addEventListener("log", (e) => {
      const entry = JSON.parse((e as MessageEvent).data) as LogEntry;
      setLogs((prev) => [...prev.slice(-499), entry]);
    });
    es.addEventListener("update", () => loadStats());
    return () => es.close();
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Quick tunnel mode &mdash; ephemeral{" "}
          <span className="mono">trycloudflare.com</span> URLs.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={Zap} label="Mode">
          <Badge variant="warning" className="text-sm">
            quick
          </Badge>
        </StatCard>
        <StatCard icon={Activity} label="Running">
          <span className="text-sm">
            {settings?.quickRunning ?? 0} / {total}
          </span>
        </StatCard>
        <StatCard icon={Globe} label="Mappings">
          <span className="text-sm">{total}</span>
        </StatCard>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">quick tunnel logs</CardTitle>
        </CardHeader>
        <CardContent>
          <LogBox logs={logs} />
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription className="flex items-center gap-2">
          <Icon className="h-4 w-4" /> {label}
        </CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
