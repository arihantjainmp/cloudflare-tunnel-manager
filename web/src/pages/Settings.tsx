import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ShieldCheck, Zap, AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { api, Settings as SettingsData, TunnelMode } from "@/lib/api";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function Settings({ onChanged }: { onChanged: () => void }) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [target, setTarget] = useState<TunnelMode | null>(null);
  const [switching, setSwitching] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function load() {
    setSettings(await api.get<SettingsData>("/api/settings"));
  }

  useEffect(() => {
    load();
  }, []);

  async function doSwitch() {
    if (!target) return;
    setSwitching(true);
    try {
      await api.post("/api/settings/mode", { mode: target });
      toast.success(`Switched to ${target} mode`);
      setTarget(null);
      onChanged();
    } catch {
      toast.error("Failed to switch mode");
    } finally {
      setSwitching(false);
    }
  }

  async function doDeleteTunnel() {
    setDeleting(true);
    try {
      const res = await api.post<{
        dnsDeleted: number;
        dnsFailed: number;
        tunnelDeleted: boolean;
      }>("/api/tunnel/delete");
      toast.success(
        `Tunnel deleted (${res.dnsDeleted} DNS records removed${
          res.dnsFailed ? `, ${res.dnsFailed} failed` : ""
        })`
      );
      setConfirmDelete(false);
      onChanged();
    } catch {
      toast.error("Failed to delete tunnel");
    } finally {
      setDeleting(false);
    }
  }

  if (!settings) {
    return <div className="text-muted-foreground">Loading...</div>;
  }

  const current = settings.tunnelMode;
  const other: TunnelMode = current === "quick" ? "persistent" : "quick";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Manage your tunnel configuration.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            {current === "quick" ? (
              <Zap className="h-4 w-4 text-amber-500" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-primary" />
            )}
            Tunnel mode
          </CardTitle>
          <CardDescription>
            Currently using{" "}
            <Badge variant={current === "quick" ? "warning" : "default"}>
              {current}
            </Badge>{" "}
            mode.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {current === "persistent" ? (
            <div className="space-y-1 text-muted-foreground">
              <div>
                Zone:{" "}
                <span className="mono text-foreground">
                  {settings.zone || "-"}
                </span>
              </div>
              <div>
                Tunnel:{" "}
                <span className="mono text-foreground">
                  {settings.tunnelName || "-"}
                </span>
              </div>
              <div>
                Cloudflare:{" "}
                {settings.cloudflareConnected ? "connected" : "not connected"}
              </div>
            </div>
          ) : (
            <div className="text-muted-foreground">
              {settings.quickRunning} quick tunnel(s) running.
            </div>
          )}

          <Button variant="outline" onClick={() => setTarget(other)}>
            Switch to {other} mode
          </Button>
        </CardContent>
      </Card>

      {current === "persistent" && (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-destructive">
              <Trash2 className="h-4 w-4" />
              Delete tunnel
            </CardTitle>
            <CardDescription>
              Removes all DNS records and the tunnel from your Cloudflare
              account and clears every mapping. You stay logged in and can
              recreate a tunnel afterwards.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="destructive"
              onClick={() => setConfirmDelete(true)}
            >
              Delete tunnel &amp; clean up Cloudflare
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Delete tunnel?
            </DialogTitle>
            <DialogDescription>
              This deletes <strong>all DNS records</strong> and the{" "}
              <strong>tunnel</strong> from your Cloudflare account, and removes
              every mapping here. This cannot be undone. Your Cloudflare login
              (cert.pem) is kept so you can create a new tunnel.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={doDeleteTunnel}
              disabled={deleting}
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete tunnel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Switch to {target} mode?
            </DialogTitle>
            <DialogDescription>
              This stops all running tunnels and{" "}
              <strong>removes all existing mappings</strong>, because the two
              modes use incompatible URL models.
              {current === "persistent" &&
                " Your DNS records and the tunnel will also be deleted from Cloudflare (you stay logged in)."}
              {target === "persistent" &&
                " You'll be guided through tunnel creation next."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={doSwitch}
              disabled={switching}
            >
              {switching && <Loader2 className="h-4 w-4 animate-spin" />}
              Switch mode
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
