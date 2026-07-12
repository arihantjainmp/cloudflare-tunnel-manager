import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Plus, AlertTriangle, CheckCircle2, Copy } from "lucide-react";
import { api, ApiError, Container, Reachability, TunnelMode } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface Props {
  mode: "discovery" | "manual";
  tunnelMode: TunnelMode;
  zone: string;
  onCreated: () => void;
}

export function AddMappingDialog({ mode, tunnelMode, zone, onCreated }: Props) {
  const isQuick = tunnelMode === "quick";
  const [open, setOpen] = useState(false);
  const [containers, setContainers] = useState<Container[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [subdomain, setSubdomain] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState<string>("");
  const [scheme, setScheme] = useState<"http" | "https">("http");
  const [noTlsVerify, setNoTlsVerify] = useState(false);
  const [reach, setReach] = useState<Reachability | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedContainer = containers.find((c) => c.name === selected);

  useEffect(() => {
    if (open && mode === "discovery") {
      api
        .get<{ containers: Container[] }>("/api/containers")
        .then((r) =>
          setContainers(
            r.containers.filter((c) => c.name !== "" && c.state === "running")
          )
        )
        .catch(() => setContainers([]));
    }
  }, [open, mode]);

  // When a container is picked, prefill host + first port and check reachability.
  useEffect(() => {
    if (mode !== "discovery" || !selectedContainer) return;
    setHost(selectedContainer.name);
    if (selectedContainer.ports.length && !port) {
      setPort(String(selectedContainer.ports[0].privatePort));
    }
    api
      .get<Reachability>(
        `/api/containers/reachability?host=${encodeURIComponent(
          selectedContainer.name
        )}`
      )
      .then(setReach)
      .catch(() => setReach(null));
  }, [selected]);

  function reset() {
    setSelected("");
    setSubdomain("");
    setHost("");
    setPort("");
    setScheme("http");
    setNoTlsVerify(false);
    setReach(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const portNum = Number(port);
    if (!portNum || portNum < 1 || portNum > 65535) {
      toast.error("Enter a valid port");
      return;
    }
    setSaving(true);
    try {
      const payload = isQuick
        ? { targetHost: host.trim(), targetPort: portNum, scheme }
        : {
            subdomain: subdomain.trim().toLowerCase(),
            targetHost: host.trim(),
            targetPort: portNum,
            scheme,
            noTlsVerify,
          };
      await api.post("/api/mappings", payload);
      toast.success(
        isQuick ? "Quick tunnel starting..." : `Mapped ${fqdnPreview}`
      );
      setOpen(false);
      reset();
      onCreated();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to create mapping";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const fqdnPreview =
    subdomain.trim().toLowerCase() === zone || !subdomain.trim()
      ? subdomain.trim().toLowerCase() || `subdomain.${zone}`
      : `${subdomain.trim().toLowerCase()}.${zone}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4" /> Add mapping
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add mapping</DialogTitle>
          <DialogDescription>
            Route a public subdomain to a container/service through your tunnel.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          {mode === "discovery" && (
            <div className="space-y-2">
              <Label>Container</Label>
              <Select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">Select a container...</option>
                {containers.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="host">Target host</Label>
              <Input
                id="host"
                placeholder="container-name"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                disabled={mode === "discovery" && !!selectedContainer}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="port">Port</Label>
              {mode === "discovery" &&
              selectedContainer &&
              selectedContainer.ports.length > 0 ? (
                <Select value={port} onChange={(e) => setPort(e.target.value)}>
                  {selectedContainer.ports.map((p) => (
                    <option key={p.privatePort} value={p.privatePort}>
                      {p.privatePort}/{p.type}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  id="port"
                  type="number"
                  placeholder="4590"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  required
                />
              )}
            </div>
          </div>

          {reach && reach.known && !reach.reachable && (
            <ReachabilityWarning host={host} reach={reach} />
          )}
          {reach && reach.known && reach.reachable && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
              <CheckCircle2 className="h-4 w-4" />
              Reachable via shared network: {reach.sharedNetworks.join(", ")}
            </div>
          )}

          {!isQuick && (
            <div className="space-y-2">
              <Label htmlFor="subdomain">Subdomain</Label>
              <Input
                id="subdomain"
                placeholder="app"
                value={subdomain}
                onChange={(e) => setSubdomain(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Public URL:{" "}
                <span className="mono text-foreground">
                  https://{fqdnPreview}
                </span>
              </p>
            </div>
          )}

          {isQuick && (
            <p className="rounded-md border border-amber-600/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
              A random <span className="mono">*.trycloudflare.com</span> URL
              will be generated and shown once the tunnel connects. It changes
              on restart.
            </p>
          )}

          <div className="grid grid-cols-2 items-end gap-3">
            <div className="space-y-2">
              <Label>Origin scheme</Label>
              <Select
                value={scheme}
                onChange={(e) => setScheme(e.target.value as "http" | "https")}
              >
                <option value="http">http</option>
                <option value="https">https</option>
              </Select>
            </div>
            {!isQuick && scheme === "https" && (
              <div className="flex items-center gap-2 pb-2">
                <Switch
                  checked={noTlsVerify}
                  onCheckedChange={setNoTlsVerify}
                  id="notls"
                />
                <Label htmlFor="notls" className="cursor-pointer">
                  No TLS verify
                </Label>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Create mapping
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReachabilityWarning({
  host,
  reach,
}: {
  host: string;
  reach: Reachability;
}) {
  const suggestedNetwork = reach.targetNetworks[0] || "<network>";
  const cmd = `docker network connect ${suggestedNetwork} cf-tunnel-manager`;
  return (
    <div className="space-y-2 rounded-md border border-amber-600/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
      <div className="flex items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4" />
        Not on a shared network with {host}
      </div>
      <p className="text-amber-500/90">
        The tunnel may not reach this container. Connect the manager to its
        network:
      </p>
      <div className="flex items-center gap-2">
        <code className="mono flex-1 rounded bg-black/40 px-2 py-1 text-[11px] text-foreground">
          {cmd}
        </code>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => {
            navigator.clipboard.writeText(cmd);
            toast.success("Copied");
          }}
        >
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
