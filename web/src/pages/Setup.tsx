import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Cloud,
  Loader2,
  ExternalLink,
  Check,
  ShieldCheck,
  Network,
  UserCog,
  Zap,
  Route,
} from "lucide-react";
import {
  api,
  ApiError,
  Capabilities,
  LoginSession,
  TunnelMode,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Phase = "mode" | "cf" | "tunnel" | "admin";

interface SetupProps {
  caps: Capabilities | null;
  onComplete: () => void;
}

export function Setup({ caps, onComplete }: SetupProps) {
  const [mode, setMode] = useState<TunnelMode | null>(caps?.tunnelMode ?? null);

  const initialPhase: Phase = (() => {
    if (!caps?.steps.modeSelected) return "mode";
    if (caps.tunnelMode === "quick") return "admin";
    if (!caps.steps.cloudflareLogin) return "cf";
    if (!caps.steps.tunnel) return "tunnel";
    return "admin";
  })();

  const [phase, setPhase] = useState<Phase>(initialPhase);

  const steps =
    mode === "quick"
      ? [
          { key: "mode", label: "Mode", icon: Route },
          { key: "admin", label: "Admin", icon: UserCog },
        ]
      : [
          { key: "mode", label: "Mode", icon: Route },
          { key: "cf", label: "Cloudflare", icon: ShieldCheck },
          { key: "tunnel", label: "Tunnel", icon: Network },
          { key: "admin", label: "Admin", icon: UserCog },
        ];

  const currentIndex = steps.findIndex((s) => s.key === phase);

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl">
        <div className="mb-8 flex items-center justify-center gap-2">
          <Cloud className="h-7 w-7 text-primary" />
          <h1 className="text-xl font-semibold">Set up Tunnel Manager</h1>
        </div>

        <div className="mb-6 flex items-center justify-between">
          {steps.map((s, i) => (
            <div key={s.key} className="flex flex-1 items-center">
              <div
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full border text-sm",
                  i < currentIndex &&
                    "border-primary bg-primary text-primary-foreground",
                  i === currentIndex && "border-primary text-primary",
                  i > currentIndex && "border-border text-muted-foreground"
                )}
              >
                {i < currentIndex ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <s.icon className="h-4 w-4" />
                )}
              </div>
              {i < steps.length - 1 && (
                <div
                  className={cn(
                    "mx-2 h-0.5 flex-1",
                    i < currentIndex ? "bg-primary" : "bg-border"
                  )}
                />
              )}
            </div>
          ))}
        </div>

        {phase === "mode" && (
          <ModeStep
            onSelected={(m) => {
              setMode(m);
              setPhase(m === "quick" ? "admin" : "cf");
            }}
          />
        )}
        {phase === "cf" && <CloudflareStep onDone={() => setPhase("tunnel")} />}
        {phase === "tunnel" && <TunnelStep onDone={() => setPhase("admin")} />}
        {phase === "admin" && <AdminStep onDone={onComplete} />}
      </div>
    </div>
  );
}

function ModeStep({ onSelected }: { onSelected: (m: TunnelMode) => void }) {
  const [saving, setSaving] = useState<TunnelMode | null>(null);

  async function choose(mode: TunnelMode) {
    setSaving(mode);
    try {
      await api.post("/api/setup/mode", { mode });
      onSelected(mode);
    } catch {
      toast.error("Failed to set mode");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="space-y-4">
      <button
        onClick={() => choose("persistent")}
        disabled={!!saving}
        className="w-full text-left transition-colors"
      >
        <Card className="hover:border-primary">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Persistent tunnel
              {saving === "persistent" && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
            </CardTitle>
            <CardDescription>
              Log in to Cloudflare and route custom subdomains on your own
              domain (e.g. <span className="mono">app.example.com</span>).
              Stable URLs. Recommended for real use.
            </CardDescription>
          </CardHeader>
        </Card>
      </button>

      <button
        onClick={() => choose("quick")}
        disabled={!!saving}
        className="w-full text-left transition-colors"
      >
        <Card className="hover:border-primary">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Zap className="h-5 w-5 text-amber-500" />
              Quick tunnels (no login)
              {saving === "quick" && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
            </CardTitle>
            <CardDescription>
              No Cloudflare account needed. Each mapping gets a random{" "}
              <span className="mono">*.trycloudflare.com</span> URL. URLs change
              on restart and are rate-limited &mdash; great for quick sharing
              and testing, not production.
            </CardDescription>
          </CardHeader>
        </Card>
      </button>
    </div>
  );
}

function CloudflareStep({ onDone }: { onDone: () => void }) {
  const [session, setSession] = useState<LoginSession | null>(null);
  const [starting, setStarting] = useState(false);
  const pollRef = useRef<number | null>(null);

  async function start() {
    setStarting(true);
    try {
      const s = await api.post<LoginSession>("/api/setup/cf-login/start");
      setSession(s);
      if (s.done) {
        onDone();
        return;
      }
      pollRef.current = window.setInterval(async () => {
        const status = await api.get<LoginSession>(
          "/api/setup/cf-login/status"
        );
        setSession(status);
        if (status.done) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          toast.success("Cloudflare connected");
          onDone();
        } else if (status.error) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          toast.error(status.error);
        }
      }, 2000);
    } catch {
      toast.error("Failed to start Cloudflare login");
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => {
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect your Cloudflare account</CardTitle>
        <CardDescription>
          Authorize this manager to create tunnels and DNS routes. A browser
          link will appear &mdash; open it and pick the zone you want to use.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!session && (
          <Button onClick={start} disabled={starting}>
            {starting && <Loader2 className="h-4 w-4 animate-spin" />}
            Connect Cloudflare
          </Button>
        )}
        {session && !session.done && (
          <div className="space-y-3">
            {session.url ? (
              <a
                href={session.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-4 py-3 text-sm font-medium text-primary hover:bg-primary/15"
              >
                <ExternalLink className="h-4 w-4" />
                Open Cloudflare authorization page
              </a>
            ) : (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Generating authorization link...
              </div>
            )}
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Waiting for authorization to complete...
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function TunnelStep({ onDone }: { onDone: () => void }) {
  const [zone, setZone] = useState("");
  const [tunnelName, setTunnelName] = useState("home-tunnel");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/api/setup/tunnel", { zone, tunnelName });
      toast.success("Tunnel created");
      onDone();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to create tunnel";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create your tunnel</CardTitle>
        <CardDescription>
          One tunnel serves all your mappings. Enter the root domain you
          authorized and a name for the tunnel.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="zone">Root domain (zone)</Label>
            <Input
              id="zone"
              placeholder="example.com"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tunnelName">Tunnel name</Label>
            <Input
              id="tunnelName"
              placeholder="home-tunnel"
              value={tunnelName}
              onChange={(e) => setTunnelName(e.target.value)}
              required
            />
          </div>
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Create tunnel
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function AdminStep({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      toast.error("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      await api.post("/api/setup/admin", { username, password });
      toast.success("Setup complete");
      onDone();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to create admin";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create your admin account</CardTitle>
        <CardDescription>
          This protects the management UI. Use a strong password (min 8
          characters).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="admin-user">Username</Label>
            <Input
              id="admin-user"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="admin-pass">Password</Label>
            <Input
              id="admin-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="admin-confirm">Confirm password</Label>
            <Input
              id="admin-confirm"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Finish setup
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
