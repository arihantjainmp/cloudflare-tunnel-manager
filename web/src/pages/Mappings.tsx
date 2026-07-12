import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2, Globe, ExternalLink, Loader2, Copy } from "lucide-react";
import { api, Mapping, QuickUpdate, TunnelMode, TunnelStatus } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AddMappingDialog } from "@/components/AddMappingDialog";

function statusVariant(s: string): "success" | "warning" | "destructive" {
  if (s === "active") return "success";
  if (s === "pending" || s === "starting") return "warning";
  return "destructive";
}

interface MappingsProps {
  mode: "discovery" | "manual";
  tunnelMode: TunnelMode | null;
}

export function Mappings({ mode, tunnelMode }: MappingsProps) {
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [zone, setZone] = useState("");
  const [loading, setLoading] = useState(true);
  const isQuick = tunnelMode === "quick";

  async function load() {
    const [m, status] = await Promise.all([
      api.get<{ mappings: Mapping[] }>("/api/mappings"),
      api.get<TunnelStatus>("/api/tunnel/status"),
    ]);
    setMappings(m.mappings);
    setZone(status.zone || "");
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  // Live updates for quick tunnels (URL assigned / status changes).
  useEffect(() => {
    if (!isQuick) return;
    const es = new EventSource("/api/mappings/stream", {
      withCredentials: true,
    });
    es.addEventListener("update", (e) => {
      const u = JSON.parse((e as MessageEvent).data) as QuickUpdate;
      setMappings((prev) =>
        prev.map((m) =>
          m.id === u.id
            ? {
                ...m,
                public_url: u.url,
                status: u.status === "running" ? "active" : u.status,
              }
            : m
        )
      );
    });
    return () => es.close();
  }, [isQuick]);

  async function remove(id: number, label: string) {
    if (!confirm(`Remove mapping for ${label}?`)) return;
    try {
      await api.del(`/api/mappings/${id}`);
      toast.success("Mapping removed");
      load();
    } catch {
      toast.error("Failed to remove mapping");
    }
  }

  const canAdd = isQuick || !!zone;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Mappings</h1>
          <p className="text-sm text-muted-foreground">
            {isQuick
              ? "Ephemeral quick tunnels with random public URLs."
              : "Public subdomains routed to your services."}
          </p>
        </div>
        {canAdd && (
          <AddMappingDialog
            mode={mode}
            tunnelMode={tunnelMode ?? "persistent"}
            zone={zone}
            onCreated={load}
          />
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="py-12 text-center text-muted-foreground">
              Loading...
            </div>
          ) : mappings.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
              <Globe className="h-8 w-8" />
              <span>No mappings yet. Add your first one.</span>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Public URL</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mappings.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <PublicUrlCell mapping={m} />
                    </TableCell>
                    <TableCell className="mono text-xs text-muted-foreground">
                      {m.scheme}://{m.target_host}:{m.target_port}
                      {m.no_tls_verify ? " (no-tls-verify)" : ""}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(m.status)}>
                        {m.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          remove(
                            m.id,
                            m.fqdn ||
                              m.public_url ||
                              `${m.target_host}:${m.target_port}`
                          )
                        }
                        title="Remove"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PublicUrlCell({ mapping }: { mapping: Mapping }) {
  const url = mapping.fqdn ? `https://${mapping.fqdn}` : mapping.public_url;

  if (!url) {
    return (
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        generating URL...
      </span>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="mono flex items-center gap-1 text-sm text-primary hover:underline"
      >
        {url.replace(/^https?:\/\//, "")}
        <ExternalLink className="h-3 w-3" />
      </a>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        onClick={() => {
          navigator.clipboard.writeText(url);
          toast.success("Copied");
        }}
      >
        <Copy className="h-3 w-3" />
      </Button>
    </div>
  );
}
