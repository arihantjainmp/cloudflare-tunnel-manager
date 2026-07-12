import { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Globe,
  Boxes,
  LogOut,
  Cloud,
  Plug,
  PlugZap,
  Settings as SettingsIcon,
  Zap,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { TunnelMode } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface LayoutProps {
  children: ReactNode;
  username: string;
  mode: "discovery" | "manual";
  tunnelMode: TunnelMode | null;
  onLogout: () => void;
}

const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/mappings", label: "Mappings", icon: Globe, end: false },
  { to: "/containers", label: "Containers", icon: Boxes, end: false },
  { to: "/settings", label: "Settings", icon: SettingsIcon, end: false },
];

export function Layout({
  children,
  username,
  mode,
  tunnelMode,
  onLogout,
}: LayoutProps) {
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 flex-col border-r bg-card/40">
        <div className="flex items-center gap-2 px-5 py-5">
          <Cloud className="h-6 w-6 text-primary" />
          <div className="leading-tight">
            <div className="text-sm font-semibold">Tunnel Manager</div>
            <div className="text-xs text-muted-foreground">Cloudflare</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )
              }
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-3 border-t p-3">
          <div className="flex flex-wrap items-center gap-2 px-1">
            {tunnelMode === "quick" ? (
              <Badge variant="warning" className="gap-1">
                <Zap className="h-3 w-3" /> Quick
              </Badge>
            ) : (
              <Badge variant="default" className="gap-1">
                <ShieldCheck className="h-3 w-3" /> Persistent
              </Badge>
            )}
            {mode === "discovery" ? (
              <Badge variant="success" className="gap-1">
                <PlugZap className="h-3 w-3" /> Discovery
              </Badge>
            ) : (
              <Badge variant="secondary" className="gap-1">
                <Plug className="h-3 w-3" /> Manual
              </Badge>
            )}
          </div>
          <div className="flex items-center justify-between px-1">
            <span className="truncate text-sm text-muted-foreground">
              {username}
            </span>
            <Button
              variant="ghost"
              size="icon"
              onClick={onLogout}
              title="Log out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <div className="mx-auto max-w-5xl px-8 py-8">{children}</div>
      </main>
    </div>
  );
}
