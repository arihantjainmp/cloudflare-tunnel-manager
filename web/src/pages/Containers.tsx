import { useEffect, useState } from "react";
import { RefreshCw, Boxes, Info } from "lucide-react";
import { api, Container } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function Containers({ mode }: { mode: "discovery" | "manual" }) {
  const [containers, setContainers] = useState<Container[]>([]);
  const [selfNetworks, setSelfNetworks] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await api.get<{
        containers: Container[];
        selfNetworks: string[];
      }>("/api/containers");
      setContainers(res.containers.filter((c) => c.name !== ""));
      setSelfNetworks(res.selfNetworks);
    } catch {
      /* manual mode / no socket */
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (mode === "discovery") load();
  }, [mode]);

  if (mode === "manual") {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold">Containers</h1>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Info className="h-4 w-4" /> Discovery is disabled
            </CardTitle>
            <CardDescription>
              The Docker socket is not mounted, so container discovery is
              unavailable. Everything still works &mdash; you just enter target
              host and port manually when creating mappings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="mb-2 text-sm text-muted-foreground">
              To enable discovery, add this to your{" "}
              <span className="mono">docker run</span>:
            </p>
            <pre className="mono overflow-auto rounded-md border bg-black/40 p-3 text-xs">
              -v /var/run/docker.sock:/var/run/docker.sock:ro
            </pre>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Containers</h1>
          <p className="text-sm text-muted-foreground">
            Discovered on this host. Green networks are shared with the manager.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          {containers.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
              <Boxes className="h-8 w-8" />
              <span>No containers found.</span>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Image</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Ports</TableHead>
                  <TableHead>Networks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {containers.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell className="mono max-w-[180px] truncate text-xs text-muted-foreground">
                      {c.image}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          c.state === "running" ? "success" : "secondary"
                        }
                      >
                        {c.state}
                      </Badge>
                    </TableCell>
                    <TableCell className="mono text-xs">
                      {c.ports.length
                        ? c.ports.map((p) => p.privatePort).join(", ")
                        : "-"}
                    </TableCell>
                    <TableCell className="flex flex-wrap gap-1">
                      {c.networks.map((n) => (
                        <Badge
                          key={n}
                          variant={
                            selfNetworks.includes(n) ? "success" : "outline"
                          }
                        >
                          {n}
                        </Badge>
                      ))}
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
